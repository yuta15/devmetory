"""Run quality checks against a locked local database and save their report."""
from .quality import evaluate

__all__ = ('record_validation', 'report')


def record_validation(database, selected, target, registered_agents):
    with database.read() as reader:
        checks, inventory = evaluate(reader, selected, target, registered_agents)
    database.save_quality(checks, inventory)
    return checks


def report(checks):
    for name, expected, actual, status in checks:
        print(f'{status:7} {name}: expected={expected} actual={actual}')
    return int(any(row[3] == 'error' for row in checks))
