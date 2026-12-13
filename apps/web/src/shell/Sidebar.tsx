// Left navigation (prototype .sidebar/.menu): brand, "Search menu..." filter and the families
// from GET /me/menu (server decides access), titles/icons from the registry, collapsible sections.
import { useEffect, useMemo, useState } from 'react';
import { NavLink } from 'react-router-dom';
import { refreshMenu, resetMenu, useMenu } from '../lib/menu';
import { CRM_SALES_HIDDEN, filterMenu, menuOrder, mergeCrmSales, registry, withRegistryLabels, type RegistryFamily } from '../lib/registry';
import type { User } from '../types';

interface SidebarProps {
  user: User;
  open: boolean;
  onNavigate: () => void;
}

const APPROVAL_CENTER = 'approval-center';

const OWN_INBOX: Readonly<Record<string, { id: string; title: string }>> = {
  'Warehouse / WMS': { id: 'dept-inbox-warehouse', title: 'Warehouse Inbox' },
  'Quality / QMS': { id: 'dept-inbox-quality', title: 'Quality Inbox' },
  Maintenance: { id: 'dept-inbox-maintenance', title: 'Maintenance Inbox' },
  Manufacturing: { id: 'dept-inbox-production', title: 'Production Inbox' },
};

export function Sidebar({ user, open, onNavigate }: SidebarProps) {
  const [filter, setFilter] = useState('');
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const menu = useMenu();
  // Reload whenever the signed-in identity or its role/department changes.
  useEffect(() => {
    void refreshMenu();
    return () => resetMenu();
  }, [user.id, user.role, user.department]);
  const families = useMemo(() => {
    const raw =
      menu.status === 'ready'
        ? menu.families
        : registry.families.map((f) => ({ ...f, items: f.items.filter((i) => !CRM_SALES_HIDDEN.has(i.id)) }));
    const labeled = withRegistryLabels(raw);
    const execIdx = labeled.findIndex((f: RegistryFamily) => f.name === 'Executive');
    if (execIdx >= 0) {
      const regDept = registry.families.find((f: RegistryFamily) => f.name === 'Department Inboxes');
      const existingIdx = labeled.findIndex((f: RegistryFamily) => f.name === 'Department Inboxes');
      if (regDept && regDept.items.length > 0) {
        if (existingIdx >= 0) {
          const existing = labeled[existingIdx];
          if (existing && existing.items.length < regDept.items.length) {
            labeled[existingIdx] = {
              ...existing,
              name: 'Department Inboxes',
              icon: 'INBOX',
              items: regDept.items.map((i: { id: string; title: string }) => ({ id: i.id, title: i.title })),
            };
          }
        } else {
          labeled.splice(execIdx + 1, 0, {
            name: 'Department Inboxes',
            icon: 'INBOX',
            items: regDept.items.map((i: { id: string; title: string }) => ({ id: i.id, title: i.title })),
          });
        }
      }
    }
    // These sections start with their own inbox, for the people the server lets into it; the server's order is
    // the registry's, so the inbox-first rule is applied here
    if (menu.status !== 'ready') return labeled;
    const allowed = new Set(menu.families.flatMap((f) => f.items.map((i) => i.id)));
    return labeled.map((f: RegistryFamily) => {
      const inbox = OWN_INBOX[f.name];
      const items =
        inbox && allowed.has(inbox.id) && !f.items.some((i) => i.id === inbox.id) ? [inbox, ...f.items] : f.items;
      return { ...f, items: menuOrder(items) };
    });
  }, [menu.families]);
  // The Approval Center (where documents are approved) is not a module page, so the server's menu does not list it.
  // It sits next to the Approval Inbox, where people look for it, and the menu search finds it.
  const withCenter = useMemo(
    () =>
      families.map((f: RegistryFamily) => {
        const at = f.items.findIndex((i) => i.id === 'my-approvals');
        if (at < 0) return f;
        const items = [...f.items];
        items.splice(at, 0, { id: APPROVAL_CENTER, title: 'Approval Center (Approve)' });
        return { ...f, items };
      }),
    [families],
  );
  const merged = useMemo(
    () => mergeCrmSales(withCenter, (f) => f.items, (f, name, items) => ({ ...f, name, items })),
    [withCenter],
  );
  const visible = useMemo(() => filterMenu(merged, filter), [merged, filter]);

  const toggle = (name: string): void => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  };

  return (
    <aside className={open ? 'sidebar show' : 'sidebar'} id="sidebar" aria-label="Main menu">
      <div className="brand">
        <div className="logo" aria-hidden="true">
          SG
        </div>
        <div>
          <b>Sawant Group ERP</b>
          <small>ENTERPRISE ERP</small>
        </div>
      </div>
      <div className="side-search-wrap">
        <input
          className="side-search"
          type="search"
          placeholder="Search menu..."
          aria-label="Search menu"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        />
      </div>
      <nav className="menu">
        {visible.map((fam) => {
          const isCollapsed = filter.trim().length > 0 ? false : collapsed.has(fam.name);
          const listId = `menu-${fam.name.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}`;
          return (
            <div className="menu-section" key={fam.name}>
              <button
                type="button"
                className="menu-head"
                aria-expanded={!isCollapsed}
                aria-controls={listId}
                onClick={() => toggle(fam.name)}
              >
                <span>
                  {fam.icon} {fam.name}
                </span>
                <span aria-hidden="true">⌄</span>
              </button>
              <div className={isCollapsed ? 'menu-items hidden' : 'menu-items'} id={listId}>
                {fam.items.map((item) => (
                  <NavLink
                    key={item.id}
                    to={item.id === APPROVAL_CENTER ? '/approvals' : `/m/${item.id}`}
                    className={({ isActive }) => (isActive ? 'menu-item active' : 'menu-item')}
                    onClick={onNavigate}
                  >
                    {item.title}
                  </NavLink>
                ))}
              </div>
            </div>
          );
        })}
        {menu.status === 'loading' || menu.status === 'idle' ? (
          <p className="menu-empty" role="status">
            Loading menu…
          </p>
        ) : null}
        {menu.status === 'error' ? (
          <div className="menu-empty" role="alert">
            {menu.error}{' '}
            <button type="button" className="auth-link" onClick={() => void refreshMenu()}>
              Retry
            </button>
          </div>
        ) : null}
        {menu.status === 'ready' && visible.length === 0 ? (
          <p className="menu-empty">
            {filter ? 'No menu items match.' : 'No modules are available.'}
          </p>
        ) : null}
      </nav>
    </aside>
  );
}
