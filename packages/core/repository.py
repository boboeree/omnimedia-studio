"""Clean BaseRepository with parameterized SQLite CRUD, pagination, and transaction helper."""

from __future__ import annotations

import json
import re
import sqlite3
from contextlib import contextmanager
from pathlib import Path
from typing import Any, Iterator

from .database import get_conn, row_to_dict, rows_to_dicts

_IDENT_RE = re.compile(r"^[A-Za-z_][A-Za-z0-9_]*$")
_ORDER_TERM_RE = re.compile(r"^[A-Za-z_][A-Za-z0-9_]*(?:\s+(?:ASC|DESC))?$", re.IGNORECASE)


def _validate_identifier(name: str) -> str:
    if not isinstance(name, str) or not _IDENT_RE.match(name):
        raise ValueError(f"Invalid SQLite identifier: {name!r}")
    return name


def _validate_order_by(order_by: str) -> str:
    parts = [part.strip() for part in order_by.split(",") if part.strip()]
    if not parts:
        raise ValueError("Empty ORDER BY clause")
    validated: list[str] = []
    for part in parts:
        if not _ORDER_TERM_RE.match(part):
            raise ValueError(f"Invalid ORDER BY expression: {order_by!r}")
        validated.append(part)
    return ", ".join(validated)


@contextmanager
def transaction(
    conn: sqlite3.Connection | None = None,
    db_path: Path | str | None = None,
) -> Iterator[sqlite3.Connection]:
    """Parameterized SQLite transaction context helper committing on success and rolling back on error."""
    owns_conn = conn is None
    active_conn = conn if conn is not None else get_conn(db_path)
    try:
        yield active_conn
        if owns_conn:
            active_conn.commit()
    except Exception:
        active_conn.rollback()
        raise
    finally:
        if owns_conn:
            active_conn.close()


class BaseRepository:
    """Reusable parameterized SQLite repository supporting CRUD, JSON fields, and pagination."""

    table_name: str = ""
    primary_key: str = "id"
    default_order_by: str = "id DESC"
    allowed_columns: frozenset[str] | set[str] | None = None
    json_field_aliases: dict[str, str] = {}

    def __init__(
        self,
        table_name: str | None = None,
        primary_key: str | None = None,
        default_order_by: str | None = None,
        db_path: Path | str | None = None,
    ) -> None:
        resolved_table = table_name or self.table_name
        resolved_pk = primary_key or self.primary_key
        self.table_name = _validate_identifier(resolved_table)
        self.primary_key = _validate_identifier(resolved_pk)
        if default_order_by:
            self.default_order_by = _validate_order_by(default_order_by)
        else:
            self.default_order_by = _validate_order_by(self.default_order_by)
        self.db_path = db_path

    @contextmanager
    def transaction(self, conn: sqlite3.Connection | None = None) -> Iterator[sqlite3.Connection]:
        """Open or reuse a transactional connection bound to this repository's DB path."""
        with transaction(conn=conn, db_path=self.db_path) as active_conn:
            yield active_conn

    def _prepare_payload(self, data: dict[str, Any]) -> dict[str, Any]:
        prepared: dict[str, Any] = {}
        for raw_key, raw_val in data.items():
            col = self.json_field_aliases.get(raw_key, raw_key)
            _validate_identifier(col)
            if self.allowed_columns is not None and col not in self.allowed_columns:
                continue
            if col.endswith("_json") and not isinstance(raw_val, str):
                prepared[col] = json.dumps(raw_val if raw_val is not None else {}, ensure_ascii=False)
            elif isinstance(raw_val, bool):
                prepared[col] = 1 if raw_val else 0
            else:
                prepared[col] = raw_val
        return prepared

    def _build_where(
        self,
        filters: dict[str, Any] | None = None,
        search_column: str = "",
        search_query: str = "",
    ) -> tuple[str, list[Any]]:
        clauses: list[str] = []
        params: list[Any] = []

        if filters:
            for key, value in filters.items():
                if value is None:
                    continue
                col = _validate_identifier(self.json_field_aliases.get(key, key))
                if self.allowed_columns is not None and col not in self.allowed_columns:
                    raise ValueError(f"Column {col!r} is not allowed on {self.table_name}")
                if isinstance(value, (list, tuple, set)):
                    seq = list(value)
                    if not seq:
                        clauses.append("1 = 0")
                    else:
                        placeholders = ", ".join("?" for _ in seq)
                        clauses.append(f"{col} IN ({placeholders})")
                        params.extend(seq)
                elif isinstance(value, bool):
                    clauses.append(f"{col} = ?")
                    params.append(1 if value else 0)
                else:
                    clauses.append(f"{col} = ?")
                    params.append(value)

        if search_column and search_query.strip():
            s_col = _validate_identifier(search_column)
            if self.allowed_columns is not None and s_col not in self.allowed_columns:
                raise ValueError(f"Search column {s_col!r} is not allowed on {self.table_name}")
            clauses.append(f"{s_col} LIKE ?")
            params.append(f"%{search_query.strip()}%")

        where_sql = f" WHERE {' AND '.join(clauses)}" if clauses else ""
        return where_sql, params

    def get_by_id(
        self,
        entity_id: Any,
        conn: sqlite3.Connection | None = None,
    ) -> dict[str, Any] | None:
        """Fetch a single entity by primary key as a decoded dictionary."""
        sql = f"SELECT * FROM {self.table_name} WHERE {self.primary_key} = ?"
        if conn is not None:
            row = conn.execute(sql, (entity_id,)).fetchone()
            return row_to_dict(row)
        with get_conn(self.db_path) as active_conn:
            row = active_conn.execute(sql, (entity_id,)).fetchone()
            return row_to_dict(row)

    def exists(self, entity_id: Any, conn: sqlite3.Connection | None = None) -> bool:
        """Return True if a row with entity_id exists in the table."""
        sql = f"SELECT 1 FROM {self.table_name} WHERE {self.primary_key} = ? LIMIT 1"
        if conn is not None:
            return conn.execute(sql, (entity_id,)).fetchone() is not None
        with get_conn(self.db_path) as active_conn:
            return active_conn.execute(sql, (entity_id,)).fetchone() is not None

    def find_one(
        self,
        filters: dict[str, Any] | None = None,
        order_by: str = "",
        conn: sqlite3.Connection | None = None,
    ) -> dict[str, Any] | None:
        """Fetch the first row matching filters."""
        where_sql, params = self._build_where(filters=filters)
        order_clause = _validate_order_by(order_by) if order_by else self.default_order_by
        sql = f"SELECT * FROM {self.table_name}{where_sql} ORDER BY {order_clause} LIMIT 1"
        if conn is not None:
            row = conn.execute(sql, params).fetchone()
            return row_to_dict(row)
        with get_conn(self.db_path) as active_conn:
            row = active_conn.execute(sql, params).fetchone()
            return row_to_dict(row)

    def count(
        self,
        filters: dict[str, Any] | None = None,
        search_column: str = "",
        search_query: str = "",
        conn: sqlite3.Connection | None = None,
    ) -> int:
        """Count rows matching filters."""
        where_sql, params = self._build_where(
            filters=filters,
            search_column=search_column,
            search_query=search_query,
        )
        sql = f"SELECT COUNT(*) FROM {self.table_name}{where_sql}"
        if conn is not None:
            row = conn.execute(sql, params).fetchone()
            return int(row[0]) if row else 0
        with get_conn(self.db_path) as active_conn:
            row = active_conn.execute(sql, params).fetchone()
            return int(row[0]) if row else 0

    def list_all(
        self,
        filters: dict[str, Any] | None = None,
        order_by: str = "",
        limit: int = 100,
        offset: int = 0,
        search_column: str = "",
        search_query: str = "",
        conn: sqlite3.Connection | None = None,
    ) -> list[dict[str, Any]]:
        """List decoded row dicts matching filters with limit and offset."""
        safe_limit = max(1, min(1000, int(limit)))
        safe_offset = max(0, int(offset))
        where_sql, params = self._build_where(
            filters=filters,
            search_column=search_column,
            search_query=search_query,
        )
        order_clause = _validate_order_by(order_by) if order_by else self.default_order_by
        sql = f"SELECT * FROM {self.table_name}{where_sql} ORDER BY {order_clause} LIMIT ? OFFSET ?"
        query_params = [*params, safe_limit, safe_offset]
        if conn is not None:
            rows = conn.execute(sql, query_params).fetchall()
            return rows_to_dicts(rows)
        with get_conn(self.db_path) as active_conn:
            rows = active_conn.execute(sql, query_params).fetchall()
            return rows_to_dicts(rows)

    def paginate(
        self,
        filters: dict[str, Any] | None = None,
        order_by: str = "",
        limit: int = 20,
        offset: int = 0,
        search_column: str = "",
        search_query: str = "",
        conn: sqlite3.Connection | None = None,
    ) -> dict[str, Any]:
        """Return standardized paginated envelope {items, total, limit, offset, has_more}."""
        safe_limit = max(1, min(500, int(limit)))
        safe_offset = max(0, int(offset))
        if conn is not None:
            total = self.count(
                filters=filters,
                search_column=search_column,
                search_query=search_query,
                conn=conn,
            )
            items = self.list_all(
                filters=filters,
                order_by=order_by,
                limit=safe_limit,
                offset=safe_offset,
                search_column=search_column,
                search_query=search_query,
                conn=conn,
            )
        else:
            with get_conn(self.db_path) as active_conn:
                total = self.count(
                    filters=filters,
                    search_column=search_column,
                    search_query=search_query,
                    conn=active_conn,
                )
                items = self.list_all(
                    filters=filters,
                    order_by=order_by,
                    limit=safe_limit,
                    offset=safe_offset,
                    search_column=search_column,
                    search_query=search_query,
                    conn=active_conn,
                )
        return {
            "items": items,
            "total": total,
            "limit": safe_limit,
            "offset": safe_offset,
            "has_more": (safe_offset + len(items)) < total,
        }

    def create(
        self,
        data: dict[str, Any],
        conn: sqlite3.Connection | None = None,
    ) -> dict[str, Any]:
        """Insert a new row with parameterized bindings and return the persisted decoded dict."""
        payload = self._prepare_payload(data)
        if not payload:
            raise ValueError(f"Cannot insert empty payload into {self.table_name}")

        columns = list(payload.keys())
        col_sql = ", ".join(columns)
        placeholders = ", ".join("?" for _ in columns)
        values = [payload[c] for c in columns]
        sql = f"INSERT INTO {self.table_name} ({col_sql}) VALUES ({placeholders})"

        with self.transaction(conn=conn) as active_conn:
            cur = active_conn.execute(sql, values)
            entity_id = payload.get(self.primary_key, cur.lastrowid)
            created = self.get_by_id(entity_id, conn=active_conn)
            return created if created is not None else {self.primary_key: entity_id, **payload}

    def update(
        self,
        entity_id: Any,
        data: dict[str, Any],
        conn: sqlite3.Connection | None = None,
    ) -> dict[str, Any] | None:
        """Update columns on a single row by primary key and return the updated decoded dict."""
        payload = self._prepare_payload(data)
        payload.pop(self.primary_key, None)
        if not payload:
            return self.get_by_id(entity_id, conn=conn)

        assignments = ", ".join(f"{col} = ?" for col in payload.keys())
        values = [*payload.values(), entity_id]
        sql = f"UPDATE {self.table_name} SET {assignments} WHERE {self.primary_key} = ?"

        with self.transaction(conn=conn) as active_conn:
            active_conn.execute(sql, values)
            return self.get_by_id(entity_id, conn=active_conn)

    def delete(
        self,
        entity_id: Any,
        conn: sqlite3.Connection | None = None,
    ) -> bool:
        """Delete a single row by primary key and return True if a row was removed."""
        sql = f"DELETE FROM {self.table_name} WHERE {self.primary_key} = ?"
        with self.transaction(conn=conn) as active_conn:
            cur = active_conn.execute(sql, (entity_id,))
            return (cur.rowcount or 0) > 0
