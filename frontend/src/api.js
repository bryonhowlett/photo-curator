const BASE = "/api";

async function request(method, path, body) {
  const opts = {
    method,
    headers: body ? { "Content-Type": "application/json" } : {},
    body: body ? JSON.stringify(body) : undefined,
  };
  const res = await fetch(`${BASE}${path}`, opts);
  if (!res.ok) {
    const detail = await res.json().catch(() => ({ detail: res.statusText }));
    throw new Error(detail.detail || res.statusText);
  }
  return res.json();
}

export const api = {
  getState: () => request("GET", "/state"),

  browse: (path) => {
    const qs = path ? `?path=${encodeURIComponent(path)}` : "";
    return request("GET", `/browse${qs}`);
  },

  startScan: (path, threshold = 10) =>
    request("POST", "/scan", { path, threshold }),

  getScanStatus: () => request("GET", "/scan/status"),

  getGroups: (threshold = 10) =>
    request("GET", `/groups?threshold=${threshold}`),

  updateStatus: (imageIds, status) =>
    request("POST", "/status", { image_ids: imageIds, status }),

  trashImage: (imageId) =>
    request("POST", "/trash", { image_id: imageId }),

  imageUrl: (id, thumbWidth) =>
    thumbWidth
      ? `/api/image/${id}?w=${thumbWidth}`
      : `/api/image/${id}`,
};
