export class ApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

// Keep any Bearer token strictly in JS memory (persistent reload uses HttpOnly cookie set by server)
let authToken: string | null = null;

export function setAuthToken(token: string | null): void {
  authToken = token;
}

export function getAuthToken(): string | null {
  return authToken;
}

export async function apiFetch<T>(url: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers || {});
  headers.set('X-Requested-With', 'XMLHttpRequest');
  if (!headers.has('Content-Type') && options.body && typeof options.body === 'string') {
    headers.set('Content-Type', 'application/json');
  }
  if (authToken) {
    headers.set('Authorization', `Bearer ${authToken}`);
  }

  const doFetch = () =>
    fetch(url, {
      ...options,
      credentials: 'same-origin',
      headers,
    });

  let res: Response;
  try {
    res = await doFetch();
  } catch (err) {
    const method = (options.method || 'GET').toUpperCase();
    if (method === 'GET') {
      await new Promise((r) => setTimeout(r, 1200));
      res = await doFetch();
    } else {
      throw err;
    }
  }

  if ((res.status === 502 || res.status === 503 || res.status === 504) && (options.method || 'GET').toUpperCase() === 'GET') {
    await new Promise((r) => setTimeout(r, 1200));
    res = await doFetch();
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiError((data as { error?: string }).error || `Request failed (${res.status})`, res.status);
  }
  return data as T;
}

export async function downloadAuthenticatedFile(url: string, fallbackFilename: string): Promise<string> {
  const headers = new Headers();
  headers.set('X-Requested-With', 'XMLHttpRequest');
  if (authToken) {
    headers.set('Authorization', `Bearer ${authToken}`);
  }
  const res = await fetch(url, { method: 'GET', credentials: 'same-origin', headers });
  if (!res.ok) {
    const errData = await res.json().catch(() => ({}));
    throw new ApiError(
      (errData as { error?: string }).error || `Download failed (${res.status})`,
      res.status
    );
  }
  const blob = await res.blob();
  const disposition = res.headers.get('Content-Disposition') || '';
  const match = disposition.match(/filename="?([^";]+)"?/i);
  const rawFilename = match?.[1] || fallbackFilename;
  const filename = rawFilename.replace(/[^a-zA-Z0-9._-]/g, '_');

  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
  return filename;
}

export function compressImageFile(file: File, maxSize = 420): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        let { width, height } = img;
        if (width > maxSize || height > maxSize) {
          if (width >= height) {
            height = Math.round((height * maxSize) / width);
            width = maxSize;
          } else {
            width = Math.round((width * maxSize) / height);
            height = maxSize;
          }
        }
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas unavailable'));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', 0.85));
      };
      img.onerror = () => reject(new Error('Invalid image file'));
      img.src = String(reader.result);
    };
    reader.onerror = () => reject(new Error('Failed to read file'));
    reader.readAsDataURL(file);
  });
}

export function compressSignatureFile(file: File, maxWidth = 480, maxHeight = 180): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        let { width, height } = img;
        const ratio = Math.min(maxWidth / width, maxHeight / height, 1);
        width = Math.max(1, Math.round(width * ratio));
        height = Math.max(1, Math.round(height * ratio));
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas unavailable'));
          return;
        }
        ctx.clearRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/png'));
      };
      img.onerror = () => reject(new Error('Invalid signature image file'));
      img.src = String(reader.result);
    };
    reader.onerror = () => reject(new Error('Failed to read signature file'));
    reader.readAsDataURL(file);
  });
}
