export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
export const MAX_IMAGE_PIXELS = 20_000_000;
export const IMAGE_TYPES = "image/jpeg,image/png,image/webp";

async function supportedImage(file) {
  const header = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const text = String.fromCharCode(...header);
  return (
    (header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff) ||
    text.startsWith("\x89PNG\r\n\x1a\n") ||
    (text.startsWith("RIFF") && text.slice(8) === "WEBP")
  );
}

export async function openAnalysisImage(file) {
  if (!file.size || file.size > MAX_IMAGE_BYTES)
    throw new Error("Ảnh phải có dung lượng từ 1 byte đến 10 MB.");
  if (!(await supportedImage(file)))
    throw new Error("Hãy chọn ảnh JPEG, PNG hoặc WebP hợp lệ.");
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode().catch(() => {
      throw new Error("Tệp ảnh bị hỏng hoặc không đọc được.");
    });
    const width = image.naturalWidth;
    const height = image.naturalHeight;
    if (!width || !height || width * height > MAX_IMAGE_PIXELS)
      throw new Error("Ảnh vượt giới hạn 20 megapixel.");
    return { url, file, width, height };
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  }
}
