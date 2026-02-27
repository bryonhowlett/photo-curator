import { useState } from "react";
import { api } from "../api.js";

function formatBytes(bytes) {
  if (!bytes) return "—";
  const units = ["B", "KB", "MB", "GB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${value.toFixed(unit === 0 ? 0 : 1)} ${units[unit]}`;
}

function formatDate(exifDate) {
  if (!exifDate) return "No date";
  // EXIF format: "2023:05:15 14:30:00"
  const normalized = exifDate.replace(/^(\d{4}):(\d{2}):(\d{2})/, "$1-$2-$3");
  try {
    const d = new Date(normalized);
    if (isNaN(d.getTime())) return exifDate;
    return d.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
  } catch {
    return exifDate;
  }
}

const STATUS_STYLES = {
  keep: {
    border: "border-green-500",
    badge: "bg-green-600 text-white",
    label: "Keep",
  },
  trash: {
    border: "border-red-500",
    badge: "bg-red-600 text-white",
    label: "Trash",
  },
  unreviewed: {
    border: "border-gray-700",
    badge: "bg-gray-700 text-gray-300",
    label: "Unreviewed",
  },
};

export default function ImageCard({ image, localStatus, onStatusChange, locked }) {
  const [imgLoaded, setImgLoaded] = useState(false);
  const [imgError, setImgError] = useState(false);

  const status = localStatus || image.review_status;
  const style = STATUS_STYLES[status] || STATUS_STYLES.unreviewed;

  const handleClick = () => {
    if (locked) return;
    // Cycle: unreviewed → keep → trash → unreviewed
    const next = { unreviewed: "keep", keep: "trash", trash: "unreviewed" };
    onStatusChange(image.id, next[status] || "keep");
  };

  const thumbUrl = api.imageUrl(image.id, 400);

  return (
    <div
      onClick={handleClick}
      className={`relative flex flex-col rounded-xl border-2 overflow-hidden transition-all duration-150 ${style.border} ${
        locked
          ? "opacity-50 cursor-not-allowed"
          : "cursor-pointer hover:scale-[1.02] hover:shadow-lg hover:shadow-black/40"
      } bg-gray-900`}
      title={locked ? "Already reviewed — use Undo to revert" : "Click to cycle status"}
    >
      {/* Thumbnail */}
      <div className="relative bg-gray-800 aspect-[4/3] overflow-hidden">
        {!imgLoaded && !imgError && (
          <div className="absolute inset-0 flex items-center justify-center">
            <div className="w-8 h-8 border-2 border-gray-600 border-t-gray-300 rounded-full animate-spin" />
          </div>
        )}
        {imgError ? (
          <div className="absolute inset-0 flex flex-col items-center justify-center text-gray-600 gap-2">
            <svg className="w-10 h-10" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5}
                d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z"
              />
            </svg>
            <span className="text-xs">Cannot load</span>
          </div>
        ) : (
          <img
            src={thumbUrl}
            alt={image.filename}
            className={`w-full h-full object-cover transition-opacity duration-200 ${imgLoaded ? "opacity-100" : "opacity-0"}`}
            onLoad={() => setImgLoaded(true)}
            onError={() => { setImgError(true); setImgLoaded(true); }}
            draggable={false}
          />
        )}

        {/* Status badge */}
        <div className={`absolute top-2 right-2 px-2 py-0.5 rounded-full text-xs font-semibold ${style.badge}`}>
          {style.label}
        </div>

        {/* Lock icon */}
        {locked && (
          <div className="absolute top-2 left-2 text-gray-400">
            <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 20 20">
              <path fillRule="evenodd"
                d="M5 9V7a5 5 0 0110 0v2a2 2 0 012 2v5a2 2 0 01-2 2H5a2 2 0 01-2-2v-5a2 2 0 012-2zm8-2v2H7V7a3 3 0 016 0z"
                clipRule="evenodd"
              />
            </svg>
          </div>
        )}
      </div>

      {/* Metadata */}
      <div className="p-2.5 flex flex-col gap-1 min-w-0">
        <p className="text-sm font-medium text-gray-200 truncate" title={image.filename}>
          {image.filename}
        </p>
        <div className="flex items-center gap-2 text-xs text-gray-500 flex-wrap">
          {image.width && image.height && (
            <span>{image.width}×{image.height}</span>
          )}
          <span>{formatBytes(image.file_size)}</span>
          <span>{formatDate(image.exif_date)}</span>
        </div>
      </div>
    </div>
  );
}
