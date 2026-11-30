import { createContext, useCallback, useContext, useEffect, useState, type PropsWithChildren } from 'react';
import { api, type CustomerNotification } from '../api/client';
import { useProfile } from './profile';

type NotificationsContext = {
  notifications: CustomerNotification[];
  unreadCount: number;
  loading: boolean;
  issue: string;
  refresh: () => Promise<void>;
  markRead: (id: number) => Promise<void>;
  markAllRead: () => Promise<void>;
};
const Context = createContext<NotificationsContext | null>(null);

export function NotificationsProvider({ children }: PropsWithChildren) {
  const { profile } = useProfile();
  const [notifications, setNotifications] = useState<CustomerNotification[]>([]);
  const [loading, setLoading] = useState(false);
  const [issue, setIssue] = useState('');
  const refresh = useCallback(async () => {
    if (!profile) { setNotifications([]); setLoading(false); return; }
    try { setNotifications(await api.customerNotifications()); setIssue(''); }
    catch { setIssue('Updates could not be refreshed. Check your connection and try again.'); }
    finally { setLoading(false); }
  }, [profile?.id, profile?.email]);
  useEffect(() => {
    let live = true;
    setNotifications([]);
    if (profile) { setLoading(true); void refresh(); }
    const timer = profile ? setInterval(() => { if (live) void refresh(); }, 20000) : undefined;
    return () => { live = false; if (timer) clearInterval(timer); };
  }, [profile?.id, profile?.email, refresh]);
  async function markRead(id: number) {
    try {
      const saved = await api.markCustomerNotificationRead(id);
      setNotifications(previous => previous.map(row => row.id === id ? saved : row));
    } catch { setIssue('This update could not be marked as read. Try again.'); }
  }
  async function markAllRead() {
    try {
      await api.markAllCustomerNotificationsRead();
      const at = new Date().toISOString();
      setNotifications(previous => previous.map(row => row.read_at ? row : { ...row, read_at: at }));
      setIssue('');
    } catch { setIssue('Updates could not be marked as read. Try again.'); }
  }
  const unreadCount = notifications.reduce((count, row) => count + (row.read_at ? 0 : 1), 0);
  return <Context.Provider value={{ notifications, unreadCount, loading, issue, refresh, markRead, markAllRead }}>{children}</Context.Provider>;
}

export function useNotifications() {
  const value = useContext(Context);
  if (!value) throw new Error('NotificationsProvider missing');
  return value;
}
