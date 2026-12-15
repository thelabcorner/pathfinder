"""Native Boolean engine adapter.

The binary is explicitly supplied by the caller. No shell, executable
download, or hidden fallback to a different geometry algorithm.
"""
from __future__ import annotations

import json
import math
import os
import subprocess
from pathlib import Path
from typing import Any, Mapping

MAX_JSON_BYTES = 2 * 1024 * 1024

def execute_boolean(
    request: Mapping[str, Any],
    *,
    executable: str | os.PathLike[str],
    timeout: float = 15.0,
) -> dict[str, Any]:
    """Execute the same Rust contract exposed by the WASM binding."""
    return _execute(request, executable, timeout, "--boolean")

def execute_curves(
    request: Mapping[str, Any],
    *,
    executable: str | os.PathLike[str],
    timeout: float = 15.0,
) -> dict[str, Any]:
    """Experimental curve-native sweep, isolated in a bounded-time process."""
    return _execute(request, executable, timeout, "--curves")

def execute_geometry(
    action: str,
    request: Mapping[str, Any],
    *,
    executable: str | os.PathLike[str],
    timeout: float = 15.0,
) -> dict[str, Any]:
    """Explicit slice, expandStroke, isolate or algebraicProject operation."""
    if action not in ("slice", "expandStroke", "isolate", "algebraicProject"):
        raise ValueError("unknown geometry action")
    return _execute({"action": action, "request": request}, executable, timeout, "--geometry")

def _execute(request, executable, timeout, mode):
    if not math.isfinite(timeout) or not 0 < timeout <= 300:
        raise ValueError("timeout must be in (0, 300] seconds")
    binary = Path(executable).resolve(strict=True)
    if not binary.is_file():
        raise ValueError("expected native Pathfinder executable")
    data = json.dumps(request, allow_nan=False, separators=(",", ":")).encode("utf-8")
    if len(data) > MAX_JSON_BYTES:
        raise ValueError("Boolean request too large")
    result = subprocess.run(
        [str(binary), mode], input=data, capture_output=True,
        timeout=timeout, check=False, shell=False,
    )
    if result.returncode != 0:
        raise ValueError(result.stderr.decode("utf-8", errors="replace").strip() or
                         f"Pathfinder exited with status {result.returncode}")
    value = json.loads(result.stdout)
    if not isinstance(value, dict):
        raise ValueError("invalid native Boolean result")
    return value

def execute_svg(request: Mapping[str, Any], *, executable: str | os.PathLike[str], timeout: float = 15.0) -> dict[str, Any]:
    """Run SVG Boolean operations; document=True enables CSS, stroke, clip and paint normalization."""
    return _execute(request, executable, timeout, "--svg")
