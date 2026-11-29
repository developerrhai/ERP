// A picture kept in the ERP. The file address needs the signed-in user's token, which a plain <img src> cannot send,
// so the picture is fetched first and shown from memory.
import { useEffect, useState } from 'react';
import { download } from '../lib/api';

export function StoredImage({ fileId, alt, className }: { fileId: string; alt: string; className?: string }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    let alive = true;
    let made = '';
    setUrl('');
    void download(`/files/${fileId}`).then(
      ({ blob }) => {
        if (!alive) return;
        made = URL.createObjectURL(blob);
        setUrl(made);
      },
      () => undefined,
    );
    return () => {
      alive = false;
      if (made) URL.revokeObjectURL(made);
    };
  }, [fileId]);
  return <img src={url || undefined} alt={alt} className={className} />;
}
