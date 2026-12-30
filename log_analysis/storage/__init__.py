"""Public persistence capabilities. Database connections stay within storage."""
from sqlite3 import Error as StorageError

from ._collection import StoredSession
from ._read_model import open_read_model
from ._sqlite import DEFAULT_DB, open_database

__all__ = ('DEFAULT_DB', 'StorageError', 'StoredSession', 'open_database', 'open_read_model')
