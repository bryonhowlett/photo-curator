import { useCallback, useEffect, useState } from "react";
import { api } from "../api.js";
import ImageCard from "./ImageCard.jsx";

function ProgressBar({ current, total }) {
  const pct = total > 0 ? Math.round(((total - current) / total) * 100) : 0;
  return (
    <div className="flex items-center gap-3">
      <div className="flex-1 bg-gray-800 rounded-full h-2 overflow-hidden">
        <div
          className="bg-violet-500 h-full rounded-full transition-all duration-300"
          style={{ width: `${pct}%` }}
        />
      </div>
      <span className="text-sm text-gray-400 whitespace-nowrap">
        {current} of {total} groups remaining
      </span>
    </div>
  );
}

function KeyHint({ keys, label }) {
  return (
    <span className="flex items-center gap-1 text-xs text-gray-500">
      {keys.map((k) => (
        <kbd
          key={k}
          className="px-1.5 py-0.5 bg-gray-800 border border-gray-700 rounded text-gray-400 font-mono text-xs"
        >
          {k}
        </kbd>
      ))}
      <span>{label}</span>
    </span>
  );
}

export default function CullingUI({ groups: initialGroups, onRescan }) {
  const [groups, setGroups] = useState(initialGroups);
  const [groupIndex, setGroupIndex] = useState(0);
  const [localStatuses, setLocalStatuses] = useState({}); // imageId -> status
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [undoStack, setUndoStack] = useState([]); // [{id, prevStatus}]
  const [toast, setToast] = useState(null);

  const currentGroup = groups[groupIndex] ?? null;
  const unreviewed_count = groups.length;

  const showToast = (msg, type = "info") => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 2500);
  };

  const getEffectiveStatus = useCallback(
    (image) => localStatuses[image.id] ?? image.review_status,
    [localStatuses]
  );

  const handleStatusChange = useCallback((imageId, newStatus) => {
    const image = currentGroup?.images.find((img) => img.id === imageId);
    if (!image) return;
    const prev = localStatuses[imageId] ?? image.review_status;
    setUndoStack((stack) => [...stack, { id: imageId, prevStatus: prev }]);
    setLocalStatuses((prev) => ({ ...prev, [imageId]: newStatus }));
  }, [currentGroup, localStatuses]);

  const handleUndo = () => {
    if (undoStack.length === 0) return;
    const last = undoStack[undoStack.length - 1];
    setUndoStack((s) => s.slice(0, -1));
    setLocalStatuses((prev) => ({ ...prev, [last.id]: last.prevStatus }));
    showToast("Undone");
  };

  const handleKeepAll = useCallback(() => {
    if (!currentGroup) return;
    const updates = {};
    const undoEntries = [];
    for (const img of currentGroup.images) {
      if (img.review_status === "unreviewed") {
        undoEntries.push({ id: img.id, prevStatus: localStatuses[img.id] ?? img.review_status });
        updates[img.id] = "keep";
      }
    }
    setUndoStack((s) => [...s, ...undoEntries]);
    setLocalStatuses((prev) => ({ ...prev, ...updates }));
    showToast("Marked all unreviewed as Keep");
  }, [currentGroup, localStatuses]);

  const handleTrashSelected = useCallback(() => {
    if (!currentGroup) return;
    const updates = {};
    const undoEntries = [];
    for (const img of currentGroup.images) {
      const eff = localStatuses[img.id] ?? img.review_status;
      if (eff === "keep" && img.review_status === "unreviewed") {
        undoEntries.push({ id: img.id, prevStatus: eff });
        updates[img.id] = "trash";
      }
    }
    if (Object.keys(updates).length === 0) {
      showToast("No locally-selected images to trash");
      return;
    }
    setUndoStack((s) => [...s, ...undoEntries]);
    setLocalStatuses((prev) => ({ ...prev, ...updates }));
    showToast("Marked selected as Trash");
  }, [currentGroup, localStatuses]);

  const applyAndAdvance = useCallback(async () => {
    if (!currentGroup || saving) return;
    setSaving(true);
    setError(null);
    try {
      const keepIds = [];
      const trashIds = [];
      const unreviewedIds = [];

      for (const img of currentGroup.images) {
        const eff = localStatuses[img.id] ?? img.review_status;
        if (eff === img.review_status) continue; // No change
        if (eff === "keep") keepIds.push(img.id);
        else if (eff === "trash") trashIds.push(img.id);
        else unreviewedIds.push(img.id);
      }

      // Apply status updates
      if (keepIds.length > 0) await api.updateStatus(keepIds, "keep");
      if (unreviewedIds.length > 0) await api.updateStatus(unreviewedIds, "unreviewed");

      // Trash: update status then move file
      for (const id of trashIds) {
        await api.updateStatus([id], "trash");
        await api.trashImage(id);
      }

      // Advance to next group
      setLocalStatuses({});
      setUndoStack([]);
      setGroups((prev) => prev.filter((_, i) => i !== groupIndex));
      setGroupIndex((prev) => Math.max(0, prev > 0 ? prev - 1 : 0));
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  }, [currentGroup, localStatuses, saving, groupIndex]);

  const handlePrev = () => {
    setGroupIndex((i) => Math.max(0, i - 1));
    setLocalStatuses({});
    setUndoStack([]);
  };

  const handleNext = () => {
    setGroupIndex((i) => Math.min(groups.length - 1, i + 1));
    setLocalStatuses({});
    setUndoStack([]);
  };

  // Keyboard shortcuts
  useEffect(() => {
    const onKey = (e) => {
      // Ignore when typing in an input
      if (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA") return;

      switch (e.key) {
        case "k":
        case "K":
          handleKeepAll();
          break;
        case "t":
        case "T":
          handleTrashSelected();
          break;
        case "ArrowRight":
          e.preventDefault();
          applyAndAdvance();
          break;
        case "ArrowLeft":
          e.preventDefault();
          handlePrev();
          break;
        case "z":
          if (e.ctrlKey || e.metaKey) {
            e.preventDefault();
            handleUndo();
          }
          break;
        default:
          break;
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [handleKeepAll, handleTrashSelected, applyAndAdvance, handlePrev]);

  if (groups.length === 0) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-6 text-center px-4">
        <div className="w-16 h-16 rounded-full bg-green-900/40 border border-green-700 flex items-center justify-center text-3xl">
          ✓
        </div>
        <div>
          <h2 className="text-2xl font-bold text-white">All caught up!</h2>
          <p className="text-gray-400 mt-1">Every similarity group has been reviewed.</p>
        </div>
        <button
          onClick={onRescan}
          className="px-6 py-2.5 bg-violet-600 hover:bg-violet-500 rounded-lg font-semibold transition-colors"
        >
          Scan Another Folder
        </button>
      </div>
    );
  }

  if (!currentGroup) {
    return (
      <div className="flex items-center justify-center h-screen text-gray-500">Loading…</div>
    );
  }

  const images = currentGroup.images;
  const unreviewedImages = images.filter(
    (img) => (localStatuses[img.id] ?? img.review_status) === "unreviewed"
  );

  return (
    <div className="min-h-screen flex flex-col">
      {/* Top bar */}
      <div className="border-b border-gray-800 px-6 py-3 flex items-center gap-4">
        <h1 className="text-base font-semibold text-white flex-shrink-0">Photo Curator</h1>
        <div className="flex-1">
          <ProgressBar current={unreviewed_count} total={unreviewed_count + groupIndex} />
        </div>
        <button
          onClick={onRescan}
          className="text-xs text-gray-500 hover:text-gray-300 transition-colors flex-shrink-0"
        >
          ← Back
        </button>
      </div>

      {/* Group header */}
      <div className="px-6 py-3 border-b border-gray-800 flex items-center justify-between">
        <div>
          <span className="text-xs text-gray-500 uppercase tracking-wide">
            Similarity Group {groupIndex + 1}
          </span>
          <h2 className="text-lg font-semibold text-white">
            {images.length} similar image{images.length !== 1 ? "s" : ""}
            {unreviewedImages.length < images.length && (
              <span className="text-sm font-normal text-gray-400 ml-2">
                ({images.length - unreviewedImages.length} already reviewed)
              </span>
            )}
          </h2>
        </div>

        <div className="flex items-center gap-2">
          {undoStack.length > 0 && (
            <button
              onClick={handleUndo}
              className="px-3 py-1.5 bg-gray-800 hover:bg-gray-700 rounded text-sm text-gray-300 transition-colors flex items-center gap-1"
              title="Ctrl+Z"
            >
              ↩ Undo
            </button>
          )}
          <button
            onClick={handleKeepAll}
            className="px-3 py-1.5 bg-green-900/50 hover:bg-green-900/80 border border-green-800 rounded text-sm text-green-300 transition-colors"
            title="K"
          >
            Keep All (K)
          </button>
          <button
            onClick={handleTrashSelected}
            className="px-3 py-1.5 bg-red-900/50 hover:bg-red-900/80 border border-red-800 rounded text-sm text-red-300 transition-colors"
            title="T"
          >
            Trash Marked (T)
          </button>
        </div>
      </div>

      {/* Image grid */}
      <div className="flex-1 overflow-y-auto p-6">
        {error && (
          <div className="mb-4 p-3 bg-red-950 border border-red-800 rounded-lg text-red-300 text-sm">
            {error}
          </div>
        )}

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4">
          {images.map((image) => {
            const dbStatus = image.review_status;
            const isLocked = dbStatus === "keep";
            return (
              <ImageCard
                key={image.id}
                image={image}
                localStatus={localStatuses[image.id]}
                onStatusChange={handleStatusChange}
                locked={isLocked}
              />
            );
          })}
        </div>
      </div>

      {/* Bottom navigation */}
      <div className="border-t border-gray-800 px-6 py-4 flex items-center justify-between">
        <div className="flex items-center gap-4">
          <KeyHint keys={["K"]} label="keep all" />
          <KeyHint keys={["T"]} label="trash marked" />
          <KeyHint keys={["←"]} label="prev group" />
          <KeyHint keys={["→"]} label="next & apply" />
          <KeyHint keys={["Ctrl", "Z"]} label="undo" />
        </div>

        <div className="flex items-center gap-3">
          <button
            onClick={handlePrev}
            disabled={groupIndex === 0}
            className="px-4 py-2 bg-gray-800 hover:bg-gray-700 disabled:opacity-30 disabled:cursor-not-allowed rounded-lg text-sm transition-colors"
          >
            ← Previous
          </button>
          <button
            onClick={applyAndAdvance}
            disabled={saving}
            className="px-6 py-2 bg-violet-600 hover:bg-violet-500 disabled:opacity-50 disabled:cursor-not-allowed rounded-lg font-semibold text-white text-sm transition-colors flex items-center gap-2"
          >
            {saving && (
              <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
            )}
            Apply & Next Group →
          </button>
        </div>
      </div>

      {/* Toast */}
      {toast && (
        <div className={`fixed bottom-20 left-1/2 -translate-x-1/2 px-4 py-2 rounded-lg text-sm font-medium shadow-lg transition-all ${
          toast.type === "error" ? "bg-red-700 text-white" : "bg-gray-700 text-gray-100"
        }`}>
          {toast.msg}
        </div>
      )}
    </div>
  );
}
