import { Link } from 'react-router-dom';
import { Api } from '../api';
import { useAsync } from '../hooks';
import { Bell } from '../icons';
import { EmptyState, ErrorState, Loading, PageHeader, timeAgo, useToast } from '../ui';

export default function Notifications() {
  const { data, error, loading, reload } = useAsync(() => Api.notifications(), []);
  const toast = useToast();
  const markAll = async () => {
    try { await Api.markRead(); reload(); toast('All caught up'); } catch (e: any) { toast(e.message, 'error'); }
  };
  const open = (id: string, read: boolean) => { if (!read) Api.markRead([id]).catch(() => {}); };
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader eyebrow="Notifications" title="What's new" actions={data && data.unread > 0 && <button className="btn-glass" onClick={markAll}>Mark all as read</button>} />
      {loading ? <Loading /> : error ? <ErrorState message={error} retry={reload} /> : !data?.items.length ? (
        <EmptyState icon={<Bell size={26} />} title="No notifications yet" body="Matches, deliveries, verification updates and thank-you notes will appear here." />
      ) : (
        <ul className="space-y-2">
          {data.items.map(n => (
            <li key={n.id}>
              <Link to={n.link || '/dashboard'} onClick={() => open(n.id, n.read)} className={`glass flex items-start gap-4 p-4 transition hover:-translate-y-0.5 ${n.read ? 'opacity-75' : ''}`}>
                <span className={`mt-1.5 size-2.5 shrink-0 rounded-full ${n.read ? 'bg-evergreen/15' : 'bg-cranberry'}`} aria-label={n.read ? 'Read' : 'Unread'} />
                <span className="flex-1">
                  <span className="flex flex-wrap items-baseline justify-between gap-2"><b className="text-evergreen">{n.title}</b><span className="text-xs text-mist">{timeAgo(n.createdAt)}</span></span>
                  <span className="mt-0.5 block text-sm text-ink/80">{n.body}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
