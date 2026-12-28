import { useEffect, useRef, useState } from 'react';
import { SwitchCamera } from 'lucide-react';
import { Dialog } from './ui.jsx';

const phone = () => matchMedia('(pointer: coarse)').matches;
const WHY = {
  NotAllowedError: 'The camera is blocked for this site. Allow it in your browser’s settings for this page, then try again.',
  NotFoundError: 'No camera was found on this device.',
  NotReadableError: 'Another app is using the camera. Close it and try again.',
};

/** Takes photos and selfies inside the app. Calls onPhoto(blob) for each one that is kept. */
export default function Camera({ onPhoto, onClose }) {
  const video = useRef(null);
  const [source, setSource] = useState(() => ({ facingMode: phone() ? 'environment' : 'user' }));
  const [cameras, setCameras] = useState([]);
  const [mirror, setMirror] = useState(false);
  const [live, setLive] = useState(false);
  const [shot, setShot] = useState(null); // {blob, url}
  const [error, setError] = useState(null);

  useEffect(() => {
    if (shot) return undefined;
    let stream; let gone = false;
    const stop = () => stream?.getTracks().forEach((t) => t.stop());
    setLive(false);
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { ...source, width: { ideal: 1920 }, height: { ideal: 1440 } } });
        if (gone) return stop();
        setMirror(stream.getVideoTracks()[0].getSettings().facingMode !== 'environment');
        video.current.srcObject = stream;
        await video.current.play();
        setLive(true);
        setCameras((await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput'));
      } catch (e) {
        if (!gone) setError(WHY[e.name] ?? 'The camera could not be started in this browser.');
      }
      return undefined;
    })();
    return () => { gone = true; stop(); };
  }, [source, shot]);
  useEffect(() => () => { if (shot) URL.revokeObjectURL(shot.url); }, [shot]);

  // Phones have several back lenses, so there it flips front and back. Elsewhere it steps through the cameras.
  const flip = () => setSource((s) => {
    if (phone()) return { facingMode: s.facingMode === 'user' ? 'environment' : 'user' };
    const now = video.current.srcObject.getVideoTracks()[0].getSettings().deviceId;
    return { deviceId: { exact: cameras[(cameras.findIndex((c) => c.deviceId === now) + 1) % cameras.length].deviceId } };
  });
  const take = () => {
    const v = video.current;
    const canvas = Object.assign(document.createElement('canvas'), { width: v.videoWidth, height: v.videoHeight });
    canvas.getContext('2d').drawImage(v, 0, 0);
    canvas.toBlob((blob) => blob && setShot({ blob, url: URL.createObjectURL(blob) }), 'image/jpeg', 0.92);
  };
  const appCamera = (e) => { if (e.target.files[0]) { onPhoto(e.target.files[0]); onClose(); } };

  if (error) return (
    <Dialog title="Camera" onClose={onClose}>
      <p role="alert">{error}</p>
      <div className="actions end">
        <button type="button" className="btn" onClick={onClose}>Close</button>
        {phone() && <label className="btn primary file">Use the camera app<input type="file" accept="image/*" capture="environment" onChange={appCamera} /></label>}
      </div>
    </Dialog>
  );
  return (
    <Dialog title={shot ? 'Keep this photo?' : 'Take a photo'} onClose={onClose}>
      {shot ? <img className="viewfinder" src={shot.url} alt="The photo you took" />
        : <video ref={video} className={`viewfinder ${mirror ? 'mirror' : ''}`} playsInline muted />}
      {shot
        ? <div className="actions end"><button type="button" className="btn" onClick={() => setShot(null)}>Retake</button><button type="button" className="btn primary" onClick={() => { onPhoto(shot.blob); onClose(); }}>Use photo</button></div>
        : <div className="actions end">
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          {cameras.length > 1 && <button type="button" className="btn" onClick={flip}><SwitchCamera size={18} aria-hidden />Switch camera</button>}
          <button type="button" className="btn primary" disabled={!live} onClick={take}>Take photo</button>
        </div>}
    </Dialog>
  );
}
