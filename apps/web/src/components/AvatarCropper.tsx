/** A square avatar crop with a zoom slider (FR-008b, react-easy-crop). */
import { useState } from "react";
import Cropper, { type Area, type Point } from "react-easy-crop";
import { useTranslation } from "react-i18next";

const CROP_ASPECT = 1;
const MIN_ZOOM = 1;
const MAX_ZOOM = 3;
const ZOOM_STEP = 0.1;
const CROPPER_HEIGHT_PX = 256;

export function AvatarCropper({
  imageUrl,
  onCropComplete,
}: {
  imageUrl: string;
  /** The chosen area in image pixels. */
  onCropComplete: (area: Area) => void;
}) {
  const { t } = useTranslation();
  const [crop, setCrop] = useState<Point>({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(MIN_ZOOM);

  return (
    <div className="flex flex-col gap-2">
      <div
        className="relative overflow-hidden rounded-md border border-line bg-pressed"
        style={{ height: CROPPER_HEIGHT_PX }}
      >
        <Cropper
          image={imageUrl}
          crop={crop}
          zoom={zoom}
          minZoom={MIN_ZOOM}
          maxZoom={MAX_ZOOM}
          aspect={CROP_ASPECT}
          // Display only: the export is the full square, and UserAvatar shows it as a circle.
          cropShape="round"
          showGrid={false}
          onCropChange={setCrop}
          onZoomChange={setZoom}
          onCropComplete={(_, pixels) => onCropComplete(pixels)}
        />
      </div>
      <label className="flex items-center gap-2 text-sm">
        {t("avatar.zoomLabel")}
        <input
          type="range"
          min={MIN_ZOOM}
          max={MAX_ZOOM}
          step={ZOOM_STEP}
          value={zoom}
          onChange={(e) => setZoom(Number(e.target.value))}
          className="flex-1"
        />
      </label>
    </div>
  );
}
