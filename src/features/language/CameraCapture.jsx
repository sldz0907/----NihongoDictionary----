import { useEffect, useRef, useState } from "react";
import { Camera } from "lucide-react";
import Modal from "../../shared/Modal";

export default function CameraCapture({ onClose, onCapture, onChooseFile }) {
  const video = useRef(null);
  const active = useRef(false);
  const [ready, setReady] = useState(false);
  const [taking, setTaking] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let disposed = false;
    let stream;
    active.current = true;
    navigator.mediaDevices
      .getUserMedia({
        video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 } },
        audio: false,
      })
      .then((media) => {
        if (disposed) media.getTracks().forEach((track) => track.stop());
        else {
          stream = media;
          video.current.srcObject = media;
        }
      })
      .catch((failure) => {
        if (disposed) return;
        setError(
          failure.name === "NotAllowedError"
            ? "Trình duyệt chưa cấp quyền camera. Bạn có thể cho phép camera hoặc chọn ảnh từ thiết bị."
            : "Không mở được camera. Bạn có thể chọn ảnh từ thiết bị.",
        );
      });
    return () => {
      disposed = true;
      active.current = false;
      stream?.getTracks().forEach((track) => track.stop());
    };
  }, []);

  function capture() {
    const frame = video.current;
    if (!frame?.videoWidth || !frame.videoHeight || taking) return;
    const canvas = document.createElement("canvas");
    const scale = Math.min(
      1,
      1920 / Math.max(frame.videoWidth, frame.videoHeight),
    );
    canvas.width = Math.round(frame.videoWidth * scale);
    canvas.height = Math.round(frame.videoHeight * scale);
    const context = canvas.getContext("2d");
    if (!context) {
      setError("Không lấy được khung hình từ camera.");
      return;
    }
    setTaking(true);
    context.drawImage(frame, 0, 0, canvas.width, canvas.height);
    canvas.toBlob(
      (blob) => {
        if (!active.current) return;
        setTaking(false);
        if (blob)
          onCapture(new File([blob], "anh-chup.jpg", { type: "image/jpeg" }));
        else setError("Không lấy được khung hình từ camera. Hãy thử lại.");
      },
      "image/jpeg",
      0.92,
    );
  }

  return (
    <Modal
      title="Chụp ảnh tiếng Nhật"
      onClose={onClose}
      className="language-camera"
    >
      <video
        ref={video}
        autoPlay
        muted
        playsInline
        onCanPlay={() => setReady(true)}
        hidden={!ready}
      />
      {!error && !ready && <p role="status">Đang mở camera…</p>}
      {error && (
        <p role="alert" className="notice error">
          {error}
        </p>
      )}
      <div className="language-actions">
        <button
          className="primary"
          disabled={!ready || taking}
          onClick={capture}
        >
          <Camera size={17} /> Chụp ảnh
        </button>
        <button className="secondary" onClick={onChooseFile}>
          Chọn ảnh có sẵn
        </button>
      </div>
    </Modal>
  );
}
