import { roleSchema, userDtoSchema, type AdminUserPatch, type Role, type UserDto } from '@coursegen/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '../api/client';

const ROLE_LABEL: Record<Role, string> = { student: 'Student', creator: 'Creator', admin: 'Admin' };

export function UserRow({ user, isSelf }: { user: UserDto; isSelf: boolean }) {
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: (patch: AdminUserPatch) =>
      apiFetch(`/api/admin/users/${user.id}`, userDtoSchema, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      }),
    onSuccess: (updated) => {
      queryClient.setQueriesData<UserDto[]>({ queryKey: ['admin-users'] }, (list) =>
        list?.map((item) => (item.id === updated.id ? updated : item)),
      );
      void queryClient.invalidateQueries({ queryKey: ['admin-users'] });
    },
  });

  // While a change is in flight show the requested value; if it fails the
  // pending value disappears and the control falls back to the saved one.
  const pending = mutation.isPending ? mutation.variables : undefined;
  const role = pending?.role ?? user.role;
  const active = pending?.active ?? user.active;
  const lockedTitle = isSelf ? "You can't change your own account" : undefined;

  return (
    <li className="card user-row" aria-label={user.name}>
      <div className="user-row__who">
        {user.avatarUrl ? (
          <img className="user-row__avatar" src={user.avatarUrl} alt="" referrerPolicy="no-referrer" />
        ) : (
          <span className="user-row__avatar" aria-hidden="true">
            🧑
          </span>
        )}
        <div className="user-row__text">
          <strong>{user.name}</strong>
          <span className="user-row__email">{user.email}</span>
        </div>
      </div>

      <div className="user-row__controls">
        <select
          aria-label="Role"
          value={role}
          disabled={isSelf || mutation.isPending}
          title={lockedTitle}
          onChange={(event) => mutation.mutate({ role: roleSchema.parse(event.target.value) })}
        >
          {roleSchema.options.map((option) => (
            <option key={option} value={option}>
              {ROLE_LABEL[option]}
            </option>
          ))}
        </select>

        <button
          type="button"
          role="switch"
          aria-label="Account enabled"
          aria-checked={active}
          className={`switch${active ? ' switch--on' : ''}`}
          disabled={isSelf || mutation.isPending}
          title={lockedTitle}
          onClick={() => mutation.mutate({ active: !active })}
        >
          <span className="switch__knob" />
        </button>
        <span className="user-row__status">{active ? 'Enabled' : 'Disabled'}</span>
      </div>

      {mutation.isError && (
        <p role="alert" className="alert user-row__error">
          Could not update this user. Please try again.
        </p>
      )}
    </li>
  );
}
