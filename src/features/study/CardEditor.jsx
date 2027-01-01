export const emptyCard = {
  front: "",
  reading: "",
  back: "",
  example: "",
  translation: "",
};
export default function CardEditor({ value, onChange }) {
  return (
    <div className="study-form">
      {[
        ["front", "Mặt trước · từ / mẫu ngữ pháp", 500],
        ["reading", "Cách đọc / cấu trúc", 500],
        ["back", "Mặt sau · nghĩa / giải thích", 10000],
        ["example", "Câu ví dụ tiếng Nhật", 3000],
        ["translation", "Nghĩa câu ví dụ", 3000],
      ].map(([key, label, max]) => (
        <label key={key}>
          {label}
          <textarea
            rows={key === "back" ? 3 : 2}
            required={key === "front" || key === "back"}
            maxLength={max}
            value={value[key] || ""}
            onChange={(e) => onChange({ ...value, [key]: e.target.value })}
          />
        </label>
      ))}
    </div>
  );
}
