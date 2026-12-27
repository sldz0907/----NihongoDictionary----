export class ApiError extends Error {
  constructor(message, status, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export async function request(path, init = {}) {
  let response;
  try {
    response = await fetch(`/api/v1${path}`, {
      credentials: "same-origin",
      ...init,
    });
  } catch (error) {
    if (error.name === "AbortError") throw error;
    throw new ApiError(
      "Không kết nối được backend Kotoba. Vui lòng thử lại.",
      0,
    );
  }
  if (response.status === 204) return null;
  const body = await response.json().catch(() => null);
  if (!response.ok)
    throw new ApiError(
      ([502, 503, 504].includes(response.status)
        ? "Backend hoặc cơ sở dữ liệu chưa sẵn sàng. Kiểm tra terminal chạy npm run dev:all rồi thử lại."
        : body?.title) ?? "Không tải được dữ liệu từ backend Kotoba.",
      response.status,
      body?.code,
    );
  if (!body)
    throw new ApiError("Backend không trả dữ liệu hợp lệ.", response.status);
  return body;
}

export async function authPost(path, payload, method = "POST") {
  const { requestToken } = await request("/auth/csrf");
  return request(path, {
    method,
    headers: {
      "X-CSRF-TOKEN": requestToken,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });
}
