import os
import sqlite3
import imagehash
from PIL import Image
from typing import Callable, Optional

IMAGE_EXTENSIONS = {
    ".jpg", ".jpeg", ".png", ".gif", ".bmp",
    ".tiff", ".tif", ".webp",
}

# EXIF tag IDs
_EXIF_DATE_ORIGINAL = 36867  # DateTimeOriginal
_EXIF_DATE_TIME = 306        # DateTime


def _get_image_files(directory: str):
    for root, dirs, files in os.walk(directory):
        # Skip .photo-trash so trashed files are never re-imported
        dirs[:] = sorted(d for d in dirs if d != ".photo-trash")
        for fname in sorted(files):
            if os.path.splitext(fname)[1].lower() in IMAGE_EXTENSIONS:
                yield os.path.join(root, fname)


def _compute_hash(file_path: str) -> Optional[str]:
    try:
        with Image.open(file_path) as img:
            img.load()
            return str(imagehash.dhash(img))
    except Exception:
        return None


def _get_exif_date(img: Image.Image) -> Optional[str]:
    try:
        exif = img.getexif()
        if exif:
            for tag in (_EXIF_DATE_ORIGINAL, _EXIF_DATE_TIME):
                val = exif.get(tag)
                if val:
                    return str(val)
    except Exception:
        pass
    return None


def _open_image_meta(file_path: str):
    """Returns (hash_str, exif_date, width, height). Any may be None on error."""
    try:
        with Image.open(file_path) as img:
            img.load()
            hash_str = str(imagehash.dhash(img))
            exif_date = _get_exif_date(img)
            width, height = img.size
            return hash_str, exif_date, width, height
    except Exception:
        return None, None, None, None


# ---------------------------------------------------------------------------
# Main scan function
# ---------------------------------------------------------------------------

def scan_directory(
    db_path: str,
    scan_path: str,
    progress_callback: Optional[Callable[[int, int], None]] = None,
):
    conn = sqlite3.connect(db_path, timeout=30)
    conn.execute("PRAGMA journal_mode=WAL")

    # Load every existing record keyed by file_path
    existing_by_path: dict[str, dict] = {}
    existing_by_hash: dict[str, list[dict]] = {}

    for row in conn.execute(
        "SELECT id, file_path, hash, last_modified, review_status FROM images"
    ):
        rec = {
            "id": row[0],
            "file_path": row[1],
            "hash": row[2],
            "last_modified": row[3],
            "review_status": row[4],
        }
        existing_by_path[row[1]] = rec
        if row[2]:
            existing_by_hash.setdefault(row[2], []).append(rec)

    # Snapshot of IDs that existed before this scan
    original_ids = set(r["id"] for r in existing_by_path.values())
    found_ids: set[int] = set()

    image_files = list(_get_image_files(scan_path))
    total = len(image_files)

    for idx, file_path in enumerate(image_files):
        try:
            stat = os.stat(file_path)
        except OSError:
            if progress_callback:
                progress_callback(idx + 1, total)
            continue

        last_modified = stat.st_mtime
        file_size = stat.st_size

        if file_path in existing_by_path:
            rec = existing_by_path[file_path]
            found_ids.add(rec["id"])

            if abs(rec["last_modified"] - last_modified) >= 1:
                # File content may have changed – re-hash but keep review_status
                hash_str, exif_date, width, height = _open_image_meta(file_path)
                conn.execute(
                    """
                    UPDATE images
                       SET hash=?, file_size=?, last_modified=?,
                           exif_date=?, width=?, height=?
                     WHERE id=?
                    """,
                    (hash_str, file_size, last_modified, exif_date, width, height, rec["id"]),
                )
        else:
            # Path not in DB – compute hash first
            hash_str, exif_date, width, height = _open_image_meta(file_path)

            # Check if this is a renamed/moved file by matching hash to a
            # DB record whose path no longer exists on disk
            renamed_rec = None
            if hash_str and hash_str in existing_by_hash:
                for candidate in existing_by_hash[hash_str]:
                    cid = candidate["id"]
                    if cid not in found_ids and not os.path.exists(candidate["file_path"]):
                        renamed_rec = candidate
                        break

            if renamed_rec:
                conn.execute(
                    "UPDATE images SET file_path=?, file_size=?, last_modified=? WHERE id=?",
                    (file_path, file_size, last_modified, renamed_rec["id"]),
                )
                found_ids.add(renamed_rec["id"])
                # Update our in-memory index so later iterations don't double-match
                old_path = renamed_rec["file_path"]
                if old_path in existing_by_path:
                    del existing_by_path[old_path]
                renamed_rec["file_path"] = file_path
                existing_by_path[file_path] = renamed_rec
            else:
                cursor = conn.execute(
                    """
                    INSERT INTO images
                        (file_path, hash, file_size, last_modified, exif_date, width, height)
                    VALUES (?, ?, ?, ?, ?, ?, ?)
                    """,
                    (file_path, hash_str, file_size, last_modified, exif_date, width, height),
                )
                found_ids.add(cursor.lastrowid)

        if progress_callback:
            progress_callback(idx + 1, total)

    # Remove DB records for files that have disappeared and are not trashed
    for rec_id in original_ids - found_ids:
        row = conn.execute(
            "SELECT review_status FROM images WHERE id=?", (rec_id,)
        ).fetchone()
        if row and row[0] != "trash":
            conn.execute("DELETE FROM images WHERE id=?", (rec_id,))

    conn.commit()
    conn.close()


# ---------------------------------------------------------------------------
# Similarity grouping (Union-Find)
# ---------------------------------------------------------------------------

def group_by_similarity(images: list[tuple[int, str]], threshold: int = 10) -> list[list[int]]:
    """
    images: list of (id, hash_str).  Returns list of groups (each a list of ids).
    Groups are sorted largest-first.  Singletons are included.
    """
    n = len(images)
    if n == 0:
        return []

    parent = list(range(n))
    rank = [0] * n

    def find(x: int) -> int:
        root = x
        while parent[root] != root:
            root = parent[root]
        # Path compression
        while parent[x] != root:
            parent[x], x = root, parent[x]
        return root

    def union(a: int, b: int):
        ra, rb = find(a), find(b)
        if ra == rb:
            return
        if rank[ra] < rank[rb]:
            ra, rb = rb, ra
        parent[rb] = ra
        if rank[ra] == rank[rb]:
            rank[ra] += 1

    # Parse hashes once
    parsed = []
    for img_id, hash_str in images:
        try:
            parsed.append(imagehash.hex_to_hash(hash_str) if hash_str else None)
        except Exception:
            parsed.append(None)

    # O(n²) comparison – acceptable for typical photo libraries up to ~5000 images
    for i in range(n):
        if parsed[i] is None:
            continue
        for j in range(i + 1, n):
            if parsed[j] is None:
                continue
            if parsed[i] - parsed[j] <= threshold:
                union(i, j)

    groups: dict[int, list[int]] = {}
    for i in range(n):
        root = find(i)
        groups.setdefault(root, []).append(images[i][0])

    result = list(groups.values())
    result.sort(key=len, reverse=True)
    return result
