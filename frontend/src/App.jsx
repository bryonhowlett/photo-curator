import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "./api.js";
import FolderBrowser from "./components/FolderBrowser.jsx";
import CullingUI from "./components/CullingUI.jsx";

const POLL_INTERVAL_MS = 1500;

export default function App() {
  const [view, setView] = useState("browse"); // "browse" | "scanning" | "culling"
  const [scanPath, setScanPath] = useState(null);
  const [threshold, setThreshold] = useState(10);
  const [scanStatus, setScanStatus] = useState(null);
  const [groups, setGroups] = useState([]);
  const [loadingGroups, setLoadingGroups] = useState(false);
  const [error, setError] = useState(null);
  const pollRef = useRef(null);

  const stopPolling = () => {
    if (pollRef.current) {
      clearInterval(pollRef.current);
      pollRef.current = null;
    }
  };

  const loadGroups = useCallback(async (thresh) => {
    setLoadingGroups(true);
    setError(null);
    try {
      const data = await api.getGroups(thresh);
      setGroups(data.groups);
      setView("culling");
    } catch (e) {
      setError(`Failed to load groups: ${e.message}`);
      setView("browse");
    } finally {
      setLoadingGroups(false);
    }
  }, []);

  const startPolling = useCallback(
    (thresh) => {
      stopPolling();
      pollRef.current = setInterval(async () => {
        try {
          const status = await api.getScanStatus();
          setScanStatus(status);
          if (status.scan_done || !status.scan_running) {
            stopPolling();
            if (status.scan_error) {
              setError(`Scan error: ${status.scan_error}`);
              setView("browse");
            } else {
              await loadGroups(thresh);
            }
          }
        } catch (e) {
          stopPolling();
          setError(`Polling error: ${e.message}`);
          setView("browse");
        }
      }, POLL_INTERVAL_MS);
    },
    [loadGroups]
  );

  const handleStartCulling = useCallback(
    async (path, thresh) => {
      setScanPath(path);
      setThreshold(thresh);
      setError(null);
      setScanStatus({ scan_running: true, scan_current: 0, scan_total: 0, scan_done: false });
      setView("scanning");
      try {
        await api.startScan(path, thresh);
        startPolling(thresh);
      } catch (e) {
        setError(`Failed to start scan: ${e.message}`);
        setView("browse");
      }
    },
    [startPolling]
  );

  const handleRescan = useCallback(() => {
    stopPolling();
    setView("browse");
    setScanPath(null);
    setGroups([]);
    setScanStatus(null);
    setError(null);
  }, []);

  // Cleanup on unmount
  useEffect(() => () => stopPolling(), []);

  // ---- Views ----

  if (view === "browse") {
    return (
      <div>
        {error && (
          <div className="fixed top-4 left-1/2 -translate-x-1/2 z-50 px-4 py-2 bg-red-800 border border-red-600 rounded-lg text-white text-sm shadow-lg max-w-lg text-center">
            {error}
            <button onClick={() => setError(null)} className="ml-3 text-red-200 hover:text-white">✕</button>
          </div>
        )}
        <FolderBrowser onStartCulling={handleStartCulling} />
      </div>
    );
  }

  if (view === "scanning") {
    const current = scanStatus?.scan_current ?? 0;
    const total = scanStatus?.scan_total ?? 0;
    const pct = total > 0 ? Math.round((current / total) * 100) : 0;

    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-6 text-center px-4">
        <div className="w-16 h-16 rounded-full border-4 border-violet-500 border-t-transparent animate-spin" />
        <div>
          <h2 className="text-2xl font-bold text-white">Scanning…</h2>
          <p className="text-gray-400 mt-1 max-w-md truncate">{scanPath}</p>
        </div>
        {total > 0 && (
          <div className="w-80">
            <div className="bg-gray-800 rounded-full h-2 overflow-hidden">
              <div
                className="bg-violet-500 h-full rounded-full transition-all duration-300"
                style={{ width: `${pct}%` }}
              />
            </div>
            <p className="text-sm text-gray-500 mt-2">
              {current} / {total} images hashed ({pct}%)
            </p>
          </div>
        )}
        {loadingGroups && (
          <p className="text-sm text-gray-500">Computing similarity groups…</p>
        )}
        {error && (
          <div className="p-3 bg-red-950 border border-red-800 rounded-lg text-red-300 text-sm max-w-md">
            {error}
          </div>
        )}
      </div>
    );
  }

  if (view === "culling") {
    return <CullingUI groups={groups} onRescan={handleRescan} />;
  }

  return null;
}
