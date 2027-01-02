"""Verify imports without loading application code or local configuration."""
import ast
from graphlib import TopologicalSorter
from importlib.util import resolve_name
from pathlib import Path
import unittest

ROOT = Path(__file__).resolve().parents[1]
ALLOWED = {
    'adapters': {'classification', 'source'},
    'audit_samples': {'classification', 'storage'},
    'classification': set(),
    'collection': {'classification', 'storage'},
    'collector': {'classification', 'collection', 'local_sources', 'storage'},
    'hook_support': {'classification'},
    'hooks': {'collection', 'collector', 'hook_support', 'local_sources', 'storage'},
    'local_sources': {'adapters', 'source'},
    'local_validation': {'quality'},
    'notifications': set(),
    'quality': {'classification', 'source'},
    'display_evidence': {'local_sources'},
    'snapshot': {'collection', 'local_sources', 'local_validation', 'storage'},
    'source': {'notifications'},
    'storage': set(),
    'validate': {'local_sources', 'local_validation', 'storage'},
}
STORAGE_IMPORTS = {
    'audit_samples': {'open_read_model'},
    'collection': {'StorageError', 'StoredSession'},
}


def module_paths():
    for path in ROOT.rglob('*.py'):
        relative = path.relative_to(ROOT)
        if relative.parts[0] == 'tests':
            continue
        parts = relative.parent.parts if path.stem == '__init__' else relative.with_suffix('').parts
        yield '.'.join((ROOT.name, *parts)), path


def imports(tree, package, modules):
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            for name in node.names:
                yield node.lineno, name.name, None, name.asname
        elif isinstance(node, ast.ImportFrom):
            base = node.module or ''
            if node.level:
                base = resolve_name('.' * node.level + base, package)
            for name in node.names:
                child = base + '.' + name.name
                if child in modules:
                    yield node.lineno, child, None, name.asname or name.name
                else:
                    yield node.lineno, base, name.name, None


def exports(tree):
    for node in tree.body:
        if isinstance(node, ast.Assign) and any(isinstance(target, ast.Name) and target.id == '__all__'
                                                for target in node.targets):
            return set(ast.literal_eval(node.value))
    return set()


class ArchitectureTest(unittest.TestCase):
    def test_dependencies_use_public_acyclic_interfaces(self):
        paths = dict(module_paths())
        modules = {name: ast.parse(path.read_text(), filename=str(path)) for name, path in paths.items()}
        public = {name: exports(tree) for name, tree in modules.items()}
        graph = {name: set() for name in modules}
        for name, tree in modules.items():
            parts = name.split('.')
            if len(parts) == 1:
                self.assertFalse(list(imports(tree, name, modules)), name)
                continue
            owner = parts[1]
            self.assertIn(owner, ALLOWED, f'Assign a boundary for {name}')
            package = name if paths[name].stem == '__init__' else name.rpartition('.')[0]
            external_aliases = {}
            for lineno, destination, symbol, alias in imports(tree, package, modules):
                with self.subTest(module=name, line=lineno, dependency=destination, symbol=symbol):
                    if not destination.startswith(ROOT.name + '.'):
                        self.assertTrue(destination != ROOT.name, 'Import a specific public module')
                        self.assertTrue(destination.split('.')[0] not in {'sqlite3', '_sqlite3'} or owner == 'storage',
                                        'SQLite connections belong to storage')
                        continue
                    self.assertTrue(destination in modules, 'Unknown application module')
                    graph[name].add(destination)
                    target = destination.split('.')[1]
                    if owner == target:
                        if owner == 'adapters' and len(parts) > 2:
                            own_plugin = '.'.join(parts[:3])
                            self.assertTrue(destination == own_plugin or destination.startswith(own_plugin + '.')
                                            or destination == 'log_analysis.adapters._hook_payload',
                                            'An adapter may only use its own implementation or the shared Hook decoder')
                        continue
                    self.assertIn(target, ALLOWED[owner], 'Forbidden dependency direction')
                    if owner == 'local_sources' and target == 'adapters':
                        entry = destination.split('.')[2:]
                        self.assertTrue(entry and not entry[0].startswith('_')
                                        and (len(entry) == 1 or entry[1:] == ['plugin']),
                                        'Register the adapter through its entry point')
                        self.assertIn(symbol, public[destination], 'Register a declared adapter class')
                        continue
                    self.assertEqual(len(destination.split('.')), 2, 'Import through the public module')
                    if target == 'storage' and owner in STORAGE_IMPORTS:
                        self.assertIn(symbol, STORAGE_IMPORTS[owner], 'Use the storage capability for this module')
                    if symbol:
                        self.assertIn(symbol, public[destination], 'Import a declared public symbol')
                    if alias:
                        external_aliases[alias] = destination
            for node in ast.walk(tree):
                if isinstance(node, ast.Attribute) and isinstance(node.value, ast.Name):
                    destination = external_aliases.get(node.value.id)
                    if destination:
                        with self.subTest(module=name, line=node.lineno, attribute=node.attr):
                            self.assertIn(node.attr, public[destination], 'Use a declared public symbol')
        tuple(TopologicalSorter(graph).static_order())
