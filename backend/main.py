import io
import os
import shutil
import string
import threading
from typing import Optional

from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, Response
from PIL import Image
from pydantic import BaseModel

from database import get_db, get_db_path, init_db
from scanner import IMAGE_EXTENSIONS, group_by_similarity, scan_directory

# ---------------------------------------------------------------------------
# App setup
# ---------------------------------------------------------------------------

app = FastAPI(title="Photo Curator")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# ---------------------------------------------------------------------------
# In-memory state
# ---------------------------------------------------------------------------

_state_lock = threading.Lock()
_state = {
    "scan_path": None,
    "db_path": None,
    "scan_running": False,
    "scan_current": 0,
    "scan_total": 0,
    "scan_done": False,
    "scan_error": None,
}


def _get_state():
    with _state_lock:
        return dict(_state)


def _update_state(**kwargs):
    with _state_lock:
        _state.update(kwargs)


# ---------------------------------------------------------------------------
# Request / response models
# ---------------------------------------------------------------------------


class ScanRequest(BaseModel):
    path: str
    threshold: int = 10


class StatusRequest(BaseModel):
    image_ids: list[int]
    status: str  # "keep" | "trash" | "unreviewed"


class TrashRequest(BaseModel):
    image_id: int


# ---------------------------------------------------------------------------
# Helper utilities
# ---------------------------------------------------------------------------


def _require_db():
    state = _get_state()
    if not state["db_path"]:
        raise HTTPException(status_code=400, detail="No scan path configured. Run POST /scan first.")
    return state["db_path"], state["scan_path"]


def _image_row_to_dict(row) -> dict:
    d = dict(row)
    d["filename"] = os.path.basename(d["file_path"])
    return d


def _count_images_in_dir(path: str) -> int:
    try:
        return sum(
            1
            for f in os.listdir(path)
            if os.path.isfile(os.path.join(path, f))
            and os.path.splitext(f)[1].lower() in IMAGE_EXTENSIONS
        )
    except PermissionError:
        return 0


# ---------------------------------------------------------------------------
# Background scan thread
# ---------------------------------------------------------------------------


def _run_scan(scan_path: str, db_path: str):
    def progress(current: int, total: int):
        _update_state(scan_current=current, scan_total=total)

    try:
        init_db(db_path)
        scan_directory(db_path, scan_path, progress_callback=progress)
        _update_state(scan_running=False, scan_done=True, scan_error=None)
    except Exception as exc:
        _update_state(scan_running=False, scan_done=True, scan_error=str(exc))


# ---------------------------------------------------------------------------
# Endpoints
# ---------------------------------------------------------------------------


@app.get("/state")
def get_app_state():
    return _get_state()


@app.get("/browse")
def browse(path: Optional[str] = Query(default=None)):
    """Return directory listing with folder names and image counts."""
    if not path:
        # Root: list drives on Windows, "/" on Unix
        if os.name == "nt":
            drives = [
                f"{d}:\\"
                for d in string.ascii_uppercase
                if os.path.exists(f"{d}:\\")
            ]
            return {
                "path": "",
                "parent": None,
                "image_count": 0,
                "folders": [
                    {"name": d, "path": d, "image_count": _count_images_in_dir(d)}
                    for d in drives
                ],
            }
        path = "/"

    path = os.path.normpath(path)
    # Normalize Windows drive-only paths: "C:" → "C:\\" so listdir returns root
    if os.name == "nt" and len(path) == 2 and path[1] == ":":
        path += "\\"
    if not os.path.isdir(path):
        raise HTTPException(status_code=404, detail="Path not found")

    folders = []
    try:
        entries = sorted(os.listdir(path))
    except PermissionError:
        raise HTTPException(status_code=403, detail="Permission denied")

    for name in entries:
        if name.startswith("."):
            continue
        full = os.path.join(path, name)
        if os.path.isdir(full):
            folders.append(
                {
                    "name": name,
                    "path": full,
                    "image_count": _count_images_in_dir(full),
                }
            )

    parent = os.path.dirname(path)
    if parent == path:  # filesystem root
        parent = None

    return {
        "path": path,
        "parent": parent,
        "image_count": _count_images_in_dir(path),
        "folders": folders,
    }


@app.post("/scan")
def start_scan(req: ScanRequest):
    """Trigger a background scan of the selected directory."""
    scan_path = os.path.normpath(req.path)
    if not os.path.isdir(scan_path):
        raise HTTPException(status_code=400, detail="Path does not exist or is not a directory")

    state = _get_state()
    if state["scan_running"]:
        raise HTTPException(status_code=409, detail="A scan is already in progress")

    db_path = get_db_path(scan_path)
    _update_state(
        scan_path=scan_path,
        db_path=db_path,
        scan_running=True,
        scan_done=False,
        scan_current=0,
        scan_total=0,
        scan_error=None,
    )

    thread = threading.Thread(target=_run_scan, args=(scan_path, db_path), daemon=True)
    thread.start()

    return {"status": "started", "scan_path": scan_path, "db_path": db_path}


@app.get("/scan/status")
def scan_status():
    """Poll scan progress."""
    return _get_state()


@app.get("/groups")
def get_groups(threshold: int = Query(default=10, ge=0, le=64)):
    """Return similarity groups that contain at least one unreviewed image."""
    db_path, _ = _require_db()

    with get_db(db_path) as conn:
        rows = conn.execute(
            "SELECT id, hash FROM images WHERE hash IS NOT NULL"
        ).fetchall()

    image_pairs = [(r["id"], r["hash"]) for r in rows]
    raw_groups = group_by_similarity(image_pairs, threshold=threshold)

    result_groups = []
    total_groups = 0
    unreviewed_groups = 0

    with get_db(db_path) as conn:
        for group_ids in raw_groups:
            placeholders = ",".join("?" * len(group_ids))
            images = conn.execute(
                f"""
                SELECT id, file_path, hash, file_size, last_modified,
                       exif_date, review_status, width, height
                  FROM images
                 WHERE id IN ({placeholders})
                 ORDER BY exif_date ASC, file_path ASC
                """,
                group_ids,
            ).fetchall()

            if not images:
                continue

            total_groups += 1
            has_unreviewed = any(img["review_status"] == "unreviewed" for img in images)
            if not has_unreviewed:
                continue

            unreviewed_groups += 1
            result_groups.append(
                {
                    "images": [_image_row_to_dict(img) for img in images],
                }
            )

    return {
        "groups": result_groups,
        "total_groups": total_groups,
        "unreviewed_groups": unreviewed_groups,
    }


@app.post("/status")
def update_status(req: StatusRequest):
    """Update review status for one or more images."""
    if req.status not in ("keep", "trash", "unreviewed"):
        raise HTTPException(status_code=400, detail="status must be keep, trash, or unreviewed")

    db_path, _ = _require_db()

    with get_db(db_path) as conn:
        for img_id in req.image_ids:
            conn.execute(
                "UPDATE images SET review_status=? WHERE id=?",
                (req.status, img_id),
            )

    return {"updated": len(req.image_ids), "status": req.status}


@app.post("/trash")
def trash_image(req: TrashRequest):
    """Physically move a file into .photo-trash/ and mark it trashed in the DB."""
    db_path, scan_path = _require_db()

    with get_db(db_path) as conn:
        row = conn.execute(
            "SELECT file_path FROM images WHERE id=?", (req.image_id,)
        ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Image not found")

        file_path = row["file_path"]
        if not os.path.exists(file_path):
            raise HTTPException(status_code=404, detail="File not found on disk")

        # Build trash destination preserving relative path structure
        try:
            rel = os.path.relpath(file_path, scan_path)
        except ValueError:
            # On Windows, relpath fails across drives
            rel = os.path.basename(file_path)

        trash_dir = os.path.join(scan_path, ".photo-trash")
        dest_path = os.path.join(trash_dir, rel)
        os.makedirs(os.path.dirname(dest_path), exist_ok=True)

        # If the destination already exists, append a suffix
        if os.path.exists(dest_path):
            base, ext = os.path.splitext(dest_path)
            counter = 1
            while os.path.exists(f"{base}_{counter}{ext}"):
                counter += 1
            dest_path = f"{base}_{counter}{ext}"

        shutil.move(file_path, dest_path)

        conn.execute(
            "UPDATE images SET file_path=?, review_status='trash' WHERE id=?",
            (dest_path, req.image_id),
        )

    return {"image_id": req.image_id, "moved_to": dest_path}


@app.get("/image/{image_id}")
def get_image(image_id: int, w: Optional[int] = Query(default=None, ge=1, le=4000)):
    """Serve the image file. Pass ?w=N to get a thumbnail of max width N px."""
    db_path, _ = _require_db()

    with get_db(db_path) as conn:
        row = conn.execute(
            "SELECT file_path FROM images WHERE id=?", (image_id,)
        ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Image not found")
        file_path = row["file_path"]

    if not os.path.exists(file_path):
        raise HTTPException(status_code=404, detail="File not found on disk")

    if w is None:
        return FileResponse(file_path)

    # Generate thumbnail
    try:
        with Image.open(file_path) as img:
            img.load()
            # Preserve aspect ratio
            ratio = w / img.width if img.width > w else 1.0
            new_size = (int(img.width * ratio), int(img.height * ratio))
            resized = img.resize(new_size, Image.LANCZOS)
            buf = io.BytesIO()
            fmt = "JPEG" if img.mode not in ("RGBA", "P") else "PNG"
            resized.save(buf, format=fmt, quality=85)
            buf.seek(0)
            media_type = "image/jpeg" if fmt == "JPEG" else "image/png"
            return Response(content=buf.read(), media_type=media_type)
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Could not generate thumbnail: {exc}")
