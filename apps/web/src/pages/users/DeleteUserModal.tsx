// Delete confirmation. The account leaves the user list for good; records it made still show the person's name.
import { useState } from 'react';
import { Modal } from '../../components/Modal';
import { toUiMessage } from '../../lib/errors';
import type { User } from '../../types';
import { deleteUser } from './usersApi';

export function DeleteUserModal({ user, onClose, onDone }: { user: User; onClose: () => void; onDone: () => void }) {
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const confirm = (): void => {
    setPending(true);
    setError('');
    deleteUser(user.id)
      .then(onDone)
      .catch((e: unknown) => {
        setError(toUiMessage(e));
        setPending(false);
      });
  };
  return (
    <Modal
      size="sm"
      title="Delete User"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="btn danger" disabled={pending} onClick={confirm}>
            {pending ? 'Deleting…' : 'Delete'}
          </button>
        </>
      }
    >
      {error ? (
        <div className="msg error show static" role="alert">
          {error}
        </div>
      ) : null}
      <p className="confirm-text">
        {`Delete ${user.name} (${user.loginId})? They are signed out, can never sign in again and leave this list. This cannot be undone; use Deactivate if they may come back.`}
      </p>
    </Modal>
  );
}
