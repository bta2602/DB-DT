'use client';

import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type RefObject,
} from 'react';
import { createPortal } from 'react-dom';
import { useI18n } from './preferences';
import {
  drawCrop,
  fitCrop,
  openProfilePhoto,
  photoReadError,
  prepareProfilePhoto,
  type ProfilePhotoCrop,
} from './prepare-profile-photo';
import { Modal } from './shared';
import styles from './profile-photo-crop.module.css';

export type { ProfilePhotoCrop } from './prepare-profile-photo';

type Props = {
  file: File;
  initialCrop?: ProfilePhotoCrop;
  onCancel: () => void;
  onApply: (file: File, crop: ProfilePhotoCrop) => void;
  returnFocusRef?: RefObject<HTMLElement | null>;
};

export function ProfilePhotoCropDialog({
  file,
  initialCrop,
  onCancel,
  onApply,
  returnFocusRef,
}: Props) {
  const { t } = useI18n();
  const [image, setImage] = useState<ImageBitmap | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    let bitmap: ImageBitmap | undefined;
    void openProfilePhoto(file).then(
      (source) => {
        if (active) {
          bitmap = source;
          setImage(source);
        } else source.close();
      },
      (failure: unknown) => {
        if (active) setError(failure instanceof Error ? failure.message : photoReadError);
      },
    );
    return () => {
      active = false;
      bitmap?.close();
    };
  }, [file]);

  async function apply(crop: ProfilePhotoCrop) {
    if (!image || busy) return;
    setBusy(true);
    try {
      onApply(await prepareProfilePhoto(image, crop), crop);
    } catch {
      setError(photoReadError);
    } finally {
      setBusy(false);
    }
  }

  return createPortal(
    <Modal
      title={t('Кадрирование фото')}
      onClose={onCancel}
      returnFocusRef={returnFocusRef}
      closeDisabled={busy}
      className={styles.dialog}
    >
      {error ? (
        <p className="error-text" role="alert">
          {t(error)}
        </p>
      ) : image ? (
        <CropEditor
          image={image}
          initialCrop={initialCrop}
          busy={busy}
          onCancel={onCancel}
          apply={apply}
        />
      ) : (
        <p role="status">{t('Загрузка фото…')}</p>
      )}
    </Modal>,
    document.body,
  );
}

function CropEditor({
  image,
  initialCrop,
  busy,
  onCancel,
  apply,
}: Pick<Props, 'initialCrop' | 'onCancel'> & {
  image: ImageBitmap;
  busy: boolean;
  apply: (crop: ProfilePhotoCrop) => void;
}) {
  const { t } = useI18n();
  const hintId = useId();
  const canvas = useRef<HTMLCanvasElement>(null);
  const drag = useRef<{ id: number; x: number; y: number } | null>(null);
  const fullSize = Math.min(image.width, image.height);
  const [crop, setCrop] = useState<ProfilePhotoCrop>(
    () => initialCrop ?? fitCrop(image, fullSize, image.width / 2, image.height / 2),
  );
  const zoom = Math.round((fullSize / crop.size) * 100);

  useLayoutEffect(() => {
    if (canvas.current) drawCrop(canvas.current, image, crop);
  }, [image, crop]);

  function move(fractionX: number, fractionY: number) {
    setCrop((current) =>
      fitCrop(
        image,
        current.size,
        current.x + current.size * (0.5 - fractionX),
        current.y + current.size * (0.5 - fractionY),
      ),
    );
  }

  function startDrag(event: PointerEvent<HTMLCanvasElement>) {
    if (busy || !event.isPrimary || event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
  }

  function dragPhoto(event: PointerEvent<HTMLCanvasElement>) {
    const previous = drag.current;
    if (busy || previous?.id !== event.pointerId) return;
    const side = event.currentTarget.getBoundingClientRect().width;
    move((event.clientX - previous.x) / side, (event.clientY - previous.y) / side);
    previous.x = event.clientX;
    previous.y = event.clientY;
  }

  function nudge(event: KeyboardEvent<HTMLCanvasElement>) {
    const step = event.shiftKey ? 0.1 : 0.025;
    switch (event.key) {
      case 'ArrowLeft':
        move(-step, 0);
        break;
      case 'ArrowRight':
        move(step, 0);
        break;
      case 'ArrowUp':
        move(0, -step);
        break;
      case 'ArrowDown':
        move(0, step);
        break;
      default:
        return;
    }
    event.preventDefault();
  }

  return (
    <div className={styles.editor} aria-busy={busy}>
      <div className={styles.frame}>
        <canvas
          ref={canvas}
          width={384}
          height={384}
          tabIndex={0}
          aria-label={t('Область кадрирования')}
          aria-describedby={hintId}
          onPointerDown={startDrag}
          onPointerMove={dragPhoto}
          onLostPointerCapture={() => {
            drag.current = null;
          }}
          onKeyDown={busy ? undefined : nudge}
        />
      </div>
      <p className={styles.hint} id={hintId}>
        {t('Перетащите фото или сдвиньте его стрелками на клавиатуре.')}
      </p>
      <label className={styles.zoom}>
        <span>{t('Масштаб фото')}</span>
        <span aria-hidden="true">{zoom}%</span>
        <input
          type="range"
          min="100"
          max="400"
          step="1"
          value={zoom}
          aria-valuetext={`${zoom}%`}
          disabled={busy}
          onChange={(event) => {
            const size = (fullSize * 100) / Number(event.target.value);
            setCrop((current) =>
              fitCrop(image, size, current.x + current.size / 2, current.y + current.size / 2),
            );
          }}
        />
      </label>
      <div className={styles.actions}>
        <button type="button" className="button" disabled={busy} onClick={onCancel}>
          {t('Отмена')}
        </button>
        <button
          type="button"
          className="button primary"
          disabled={busy}
          onClick={() => apply(crop)}
        >
          {t('Применить кадр')}
        </button>
      </div>
    </div>
  );
}
