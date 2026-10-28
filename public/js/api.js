export class ApiError extends Error {
  constructor(message, status = 0, code = 'error') {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

async function request(path, { method = 'GET', body, headers = {} } = {}) {
  const options = {
    method,
    credentials: 'same-origin',
    headers: { ...headers }
  };

  if (body instanceof FormData) {
    options.body = body;
  } else if (body !== undefined) {
    options.headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(body);
  }

  let response;
  try {
    response = await fetch(path, options);
  } catch {
    throw new ApiError('Could not reach the server. Check your network.', 0, 'network');
  }

  const raw = await response.text();
  let data = null;
  if (raw) {
    try {
      data = JSON.parse(raw);
    } catch {
      data = null;
    }
  }

  if (!response.ok) {
    if (response.status === 401 && !path.startsWith('/api/auth/login') && !path.startsWith('/api/auth/register')) {
      window.dispatchEvent(new CustomEvent('n2n:unauthorized'));
    }
    throw new ApiError(
      data?.error?.message || `An error occurred (${response.status})`,
      response.status,
      data?.error?.code || 'http_error'
    );
  }

  return data;
}

export const api = {
  get(path) {
    return request(path);
  },
  post(path, body) {
    return request(path, { method: 'POST', body });
  },
  postForm(path, formData) {
    return request(path, { method: 'POST', body: formData });
  },
  patch(path, body) {
    return request(path, { method: 'PATCH', body });
  },
  del(path, body) {
    return request(path, { method: 'DELETE', body });
  }
};
