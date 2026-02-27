import { useEffect, useState, useCallback } from "react";
import { api } from "../api.js";

function FolderIcon() {
  return (
    <svg className="w-5 h-5 text-yellow-400 flex-shrink-0" fill="currentColor" viewBox="0 0 20 20">
      <path d="M2 6a2 2 0 012-2h5l2 2h5a2 2 0 012 2v6a2 2 0 01-2 2H4a2 2 0 01-2-2V6z" />
    </svg>
  );
}

function ChevronRight() {
  return (
    <svg className="w-4 h-4 text-gray-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
    </svg>
  );
}

function ChevronLeft() {
  return (
    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
    </svg>
  );
}

function PhotoIcon() {
  return (
    <svg className="w-4 h-4 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
        d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z"
      />
    </svg>
  );
}

export default function FolderBrowser({ onStartCulling }) {
  const [listing, setListing] = useState(null);
  const [selectedPath, setSelectedPath] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [threshold, setThreshold] = useState(10);
  const [manualPath, setManualPath] = useState("");

  const navigate = useCallback(async (path) => {
    setLoading(true);
    setError(null);
    setSelectedPath(null);
    try {
      const data = await api.browse(path);
      setListing(data);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    navigate(null);
  }, [navigate]);

  const handleFolderClick = (folder) => {
    navigate(folder.path);
  };

  const handleSelectAndCull = (path) => {
    setSelectedPath(path);
  };

  const handleNavigateManual = (e) => {
    e.preventDefault();
    if (manualPath.trim()) navigate(manualPath.trim());
  };

  const handleStartCulling = () => {
    if (!selectedPath) return;
    onStartCulling(selectedPath, threshold);
  };

  const pathParts = listing?.path
    ? listing.path.replace(/\\/g, "/").split("/").filter(Boolean)
    : [];

  return (
    <div className="min-h-screen flex flex-col">
      {/* Header */}
      <div className="border-b border-gray-800 px-6 py-4 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-violet-600 flex items-center justify-center">
            <PhotoIcon />
          </div>
          <h1 className="text-xl font-semibold text-white">Photo Curator</h1>
        </div>
        <span className="text-sm text-gray-500">Select a folder to begin culling</span>
      </div>

      <div className="flex flex-1 overflow-hidden">
        {/* Sidebar */}
        <div className="w-72 border-r border-gray-800 flex flex-col p-4 gap-4">
          <div>
            <label className="block text-xs text-gray-500 mb-1 uppercase tracking-wide">
              Similarity threshold (Hamming distance)
            </label>
            <div className="flex items-center gap-3">
              <input
                type="range"
                min={0}
                max={64}
                value={threshold}
                onChange={(e) => setThreshold(Number(e.target.value))}
                className="flex-1 accent-violet-500"
              />
              <span className="text-sm font-mono text-gray-300 w-6 text-right">{threshold}</span>
            </div>
            <p className="text-xs text-gray-600 mt-1">
              Lower = only near-identical; higher = broader matches
            </p>
          </div>

          <form onSubmit={handleNavigateManual} className="flex flex-col gap-2">
            <label className="text-xs text-gray-500 uppercase tracking-wide">
              Navigate to path
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                value={manualPath}
                onChange={(e) => setManualPath(e.target.value)}
                placeholder="C:\Photos"
                className="flex-1 bg-gray-800 border border-gray-700 rounded px-2 py-1.5 text-sm text-gray-200 placeholder-gray-600 focus:outline-none focus:border-violet-500"
              />
              <button
                type="submit"
                className="px-3 py-1.5 bg-gray-700 hover:bg-gray-600 rounded text-sm transition-colors"
              >
                Go
              </button>
            </div>
          </form>

          {selectedPath && (
            <div className="mt-auto pt-4 border-t border-gray-800">
              <p className="text-xs text-gray-500 mb-2">Selected folder:</p>
              <p className="text-sm text-violet-300 break-all mb-3">{selectedPath}</p>
              <button
                onClick={handleStartCulling}
                className="w-full py-2.5 bg-violet-600 hover:bg-violet-500 rounded-lg font-semibold text-white transition-colors"
              >
                Start Culling
              </button>
            </div>
          )}
        </div>

        {/* Main content */}
        <div className="flex-1 overflow-y-auto">
          {/* Breadcrumb */}
          {listing && (
            <div className="px-6 py-3 border-b border-gray-800 flex items-center gap-1 text-sm overflow-x-auto">
              <button
                onClick={() => navigate(null)}
                className="text-gray-400 hover:text-white transition-colors whitespace-nowrap"
              >
                Drives
              </button>
              {pathParts.map((part, i) => {
                const partPath = pathParts
                  .slice(0, i + 1)
                  .join("/")
                  .replace(/^([A-Za-z])\//, "$1:/"); // Restore Windows drive colon
                return (
                  <span key={i} className="flex items-center gap-1">
                    <ChevronRight />
                    <button
                      onClick={() => navigate(partPath)}
                      className="text-gray-400 hover:text-white transition-colors whitespace-nowrap"
                    >
                      {part || "\\"}
                    </button>
                  </span>
                );
              })}
            </div>
          )}

          {/* Back button */}
          {listing?.parent && (
            <button
              onClick={() => navigate(listing.parent)}
              className="mx-6 mt-4 flex items-center gap-2 text-sm text-gray-400 hover:text-white transition-colors"
            >
              <ChevronLeft />
              Up to parent
            </button>
          )}

          {/* Error */}
          {error && (
            <div className="m-6 p-4 bg-red-950 border border-red-800 rounded-lg text-red-300 text-sm">
              {error}
            </div>
          )}

          {/* Loading */}
          {loading && (
            <div className="flex items-center justify-center h-48 text-gray-500">
              Loading…
            </div>
          )}

          {/* Folder list */}
          {!loading && listing && (
            <div className="p-6">
              {/* Current folder info */}
              {listing.path && (
                <div className="mb-4 flex items-center justify-between">
                  <p className="text-sm text-gray-500 truncate max-w-lg">{listing.path}</p>
                  {listing.image_count > 0 && (
                    <div className="flex items-center gap-4">
                      <span className="text-sm text-gray-400 flex items-center gap-1">
                        <PhotoIcon />
                        {listing.image_count} image{listing.image_count !== 1 ? "s" : ""} here
                      </span>
                      <button
                        onClick={() => handleSelectAndCull(listing.path)}
                        className={`px-3 py-1.5 rounded text-sm transition-colors ${
                          selectedPath === listing.path
                            ? "bg-violet-600 text-white"
                            : "bg-gray-800 hover:bg-gray-700 text-gray-300"
                        }`}
                      >
                        {selectedPath === listing.path ? "✓ Selected" : "Select this folder"}
                      </button>
                    </div>
                  )}
                </div>
              )}

              {listing.folders.length === 0 && (
                <p className="text-gray-500 text-sm">No subfolders found.</p>
              )}

              <div className="grid gap-2">
                {listing.folders.map((folder) => (
                  <div
                    key={folder.path}
                    className={`flex items-center justify-between p-3 rounded-lg border cursor-pointer transition-all ${
                      selectedPath === folder.path
                        ? "border-violet-500 bg-violet-950/40"
                        : "border-gray-800 bg-gray-900 hover:border-gray-700 hover:bg-gray-800/60"
                    }`}
                    onClick={() => handleSelectAndCull(folder.path)}
                    onDoubleClick={() => handleFolderClick(folder)}
                    title="Click to select, double-click to open"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <FolderIcon />
                      <span className="text-gray-200 truncate">{folder.name}</span>
                    </div>
                    <div className="flex items-center gap-4 flex-shrink-0 ml-4">
                      {folder.image_count > 0 && (
                        <span className="text-xs text-gray-500 flex items-center gap-1">
                          <PhotoIcon />
                          {folder.image_count}
                        </span>
                      )}
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          handleFolderClick(folder);
                        }}
                        className="text-gray-600 hover:text-gray-300 transition-colors"
                        title="Open folder"
                      >
                        <ChevronRight />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
