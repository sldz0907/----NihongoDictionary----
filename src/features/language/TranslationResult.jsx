export default function TranslationResult({
  items,
  direction,
  showSource = false,
}) {
  const target = direction === "ja" ? "vi" : "ja";
  return (
    <ol className="translation-results">
      {items.map((item, index) => (
        <li key={index}>
          {(showSource || items.length > 1) && (
            <p className="small muted" lang={direction}>
              {item.source}
            </p>
          )}
          {item.text ? (
            <>
              <p className="translated-text" lang={target}>
                {item.text}
              </p>
              <p className="small muted">
                {item.method === "example"
                  ? "Câu ví dụ trong Kotoba"
                  : item.method === "grammar"
                    ? "Bản dịch theo mẫu ngữ pháp"
                    : item.method === "uncertain"
                      ? "Bản dịch tham khảo · Cần đối chiếu"
                      : "Bản dịch tham khảo từ mô hình Kotoba"}
              </p>
            </>
          ) : (
            <>
              <p className="notice" role="status">
                {item.issue}
              </p>
              {item.parts?.length > 0 && (
                <TranslationResult
                  items={item.parts}
                  direction={direction}
                  showSource
                />
              )}
            </>
          )}
        </li>
      ))}
    </ol>
  );
}
