"""Simulated per-facility stock. Reservations share the server session's lifetime."""
from __future__ import annotations

import json
import sqlite3
import threading
from contextlib import closing, contextmanager
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent.parent
DEFAULT_INVENTORY_PATH = ROOT / "data" / "inventory.json"
DB_PATH = ROOT / "data" / "lifelink_inventory.db"
VALID_GROUPS = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"]


class InventoryService:
    def __init__(self):
        self._lock = threading.Lock()
        self._reservations = {}
        self._data = json.loads(DEFAULT_INVENTORY_PATH.read_text(encoding="utf-8"))
        self._defaults = {
            "B01": {"role": "Mother bank", "links": [], "groups": self._data["groups"]},
            **self._data["facilities"],
        }
        DB_PATH.parent.mkdir(parents=True, exist_ok=True)
        with self._database() as conn:
            conn.execute("""CREATE TABLE IF NOT EXISTS facility_stock (
                facility TEXT, blood_group TEXT, units INTEGER NOT NULL CHECK(units >= 0),
                PRIMARY KEY(facility, blood_group))""")
            conn.execute("CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)")
            # Preserve the original GMC inventory when opening a pre-transfer database.
            if conn.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='inventory'").fetchone():
                conn.execute("""INSERT OR IGNORE INTO facility_stock
                                SELECT 'B01', blood_group, units FROM inventory""")
            for fid, spec in self._defaults.items():
                conn.executemany("INSERT OR IGNORE INTO facility_stock VALUES (?, ?, ?)",
                                 [(fid, g, n) for g, n in spec["groups"].items()])
            row = conn.execute("SELECT value FROM settings WHERE key='low_stock_threshold'").fetchone()
            self.low_stock_threshold = int(row[0]) if row else self._data["low_stock_threshold"]

    @contextmanager
    def _database(self):
        with self._lock, closing(sqlite3.connect(DB_PATH)) as conn, conn:
            yield conn

    def _validate(self, facility_id):
        if facility_id not in self._defaults:
            raise ValueError("Unknown stock location.")

    def _reserved(self, facility_id, group):
        return sum(n for source, _, g, n in self._reservations.values()
                   if source == facility_id and g == group)

    def get_snapshot(self):
        with self._database() as conn:
            locations = {}
            for fid, spec in self._defaults.items():
                rows = dict(conn.execute("SELECT blood_group, units FROM facility_stock WHERE facility=?", (fid,)))
                items, groups = [], {}
                for g in VALID_GROUPS:
                    reserved = self._reserved(fid, g)
                    units = groups[g] = rows[g] - reserved
                    status = "out_of_stock" if not units else "low_stock" if units <= self.low_stock_threshold else "available"
                    items.append(dict(blood_group=g, available_units=units, reserved_units=reserved, status=status))
                locations[fid] = dict(
                    blood_bank_id=fid, role=spec["role"], links=spec["links"], groups=groups, items=items,
                    total_available_units=sum(groups.values()), total_reserved_units=sum(i["reserved_units"] for i in items),
                )
            # The top-level GMC fields keep existing clients working.
            return {**locations["B01"], "simulated": True, "disclaimer": self._data["disclaimer"],
                    "low_stock_threshold": self.low_stock_threshold, "locations": locations}

    def update(self, groups, low_stock_threshold=None, facility_id="B01"):
        self._validate(facility_id)
        with self._database() as conn:
            if any(facility_id in (s, d) for s, d, _, _ in self._reservations.values()):
                raise ValueError("End the active transfer before editing this facility.")
            for g, n in groups.items():
                if g not in VALID_GROUPS or not isinstance(n, int) or n < 0:
                    raise ValueError("Enter a non-negative whole number for each blood group.")
                conn.execute("UPDATE facility_stock SET units=? WHERE facility=? AND blood_group=?",
                             (n, facility_id, g))
            if low_stock_threshold is not None:
                self.low_stock_threshold = max(0, int(low_stock_threshold))
                conn.execute("INSERT OR REPLACE INTO settings VALUES ('low_stock_threshold', ?)",
                             (str(self.low_stock_threshold),))
        return self.get_snapshot()

    def reset(self, facility_id="B01"):
        self._validate(facility_id)
        return self.update(self._defaults[facility_id]["groups"], self._data["low_stock_threshold"], facility_id)

    def reserve(self, delivery_id, blood_group, units, supplier_id="B01", hospital_id=None):
        self._validate(supplier_id)
        if hospital_id is not None:
            self._validate(hospital_id)
        if supplier_id == hospital_id:
            raise ValueError("Supplier and recipient must be different.")
        if blood_group not in VALID_GROUPS or not isinstance(units, int) or units <= 0:
            raise ValueError("Invalid blood group or number of units.")
        with self._database() as conn:
            if delivery_id in self._reservations:
                return
            row = conn.execute("SELECT units FROM facility_stock WHERE facility=? AND blood_group=?",
                               (supplier_id, blood_group)).fetchone()
            available = row[0] - self._reserved(supplier_id, blood_group)
            if units > available:
                raise ValueError(f"Insufficient simulated stock at {supplier_id}. Only {available} units available.")
            self._reservations[delivery_id] = (supplier_id, hospital_id, blood_group, units)

    def complete(self, delivery_id):
        # Commit debit and credit together. An interrupted session leaves no stranded stock.
        with self._database() as conn:
            if delivery_id not in self._reservations:
                return False
            source, target, group, n = self._reservations[delivery_id]
            conn.execute("UPDATE facility_stock SET units=units-? WHERE facility=? AND blood_group=?",
                         (n, source, group))
            if target:
                conn.execute("UPDATE facility_stock SET units=units+? WHERE facility=? AND blood_group=?",
                             (n, target, group))
            conn.commit()
            del self._reservations[delivery_id]
            return True

    def cancel(self, delivery_id):
        with self._lock:
            return self._reservations.pop(delivery_id, None) is not None
