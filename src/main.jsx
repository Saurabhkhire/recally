import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { createHashRouter, Link, NavLink, Outlet, RouterProvider, ScrollRestoration } from 'react-router-dom';
import { Home as HomeIcon, MessageCircle, Plus, Settings as SettingsIcon, SlidersHorizontal } from 'lucide-react';
import '@fontsource-variable/bricolage-grotesque';
import '@fontsource-variable/instrument-sans';
import './styles.css';
import { StoreProvider, useStore } from './store.jsx';
import { Dialog, TypeIcon, UiProvider, useUi } from './ui.jsx';
import Home from './pages/Home.jsx';
import Browse from './pages/Browse.jsx';
import RecordView from './pages/RecordView.jsx';
import RecordForm from './pages/RecordForm.jsx';
import Ask from './pages/Ask.jsx';
import Customize from './pages/Customize.jsx';
import Settings from './pages/Settings.jsx';

function Layout() {
  const store = useStore();
  const { say } = useUi();
  const [adding, setAdding] = useState(false);
  useEffect(() => { if (store.sent) say('Today’s backup was sent to your Downloads'); }, [store.sent, say]);
  if (store.status === 'loading') return null;
  if (store.status === 'error') return <div className="gate"><h1>Can’t open Recallly</h1><p>This browser isn’t letting the site store data. Private windows often block it; try a normal window.</p><button className="btn primary" onClick={store.reload}>Try again</button></div>;
  return (
    <div className="shell">
      <nav className="nav" aria-label="Main">
        <Link to="/" className="brand"><img src="./icon.svg" width="30" alt="" />Recallly</Link>
        <NavLink to="/" end><HomeIcon size={20} aria-hidden /><span>Home</span></NavLink>
        <NavLink to="/ask"><MessageCircle size={20} aria-hidden /><span>Ask</span></NavLink>
        <button className="add" onClick={() => setAdding(true)}><Plus size={20} aria-hidden /><span>Add</span></button>
        <div className="nav-types">
          {store.types.map((t) => <NavLink key={t.id} to={`/t/${t.id}`}><TypeIcon type={t} size={20} /><span>{t.plural}</span></NavLink>)}
        </div>
        <NavLink to="/customize" className="low"><SlidersHorizontal size={20} aria-hidden /><span>Customize</span></NavLink>
        <NavLink to="/settings"><SettingsIcon size={20} aria-hidden /><span>Settings</span></NavLink>
      </nav>
      <main><Outlet /></main>
      {adding && (
        <Dialog title="What are you adding?" onClose={() => setAdding(false)}>
          <div className="pick">
            {store.types.map((t) => <Link key={t.id} className="btn big" to={`/new/${t.id}`} onClick={() => setAdding(false)}><TypeIcon type={t} size={22} />{t.name}</Link>)}
          </div>
          {!store.types.length && <p>You have no types yet. <Link to="/customize" onClick={() => setAdding(false)}>Create one</Link>.</p>}
        </Dialog>
      )}
      <ScrollRestoration />
    </div>
  );
}
const Lost = () => <div className="page"><h1>Nothing here</h1><p><Link to="/">Go home</Link></p></div>;

const router = createHashRouter([{ element: <Layout />, children: [
  { path: '/', element: <Home /> },
  { path: '/ask', element: <Ask /> },
  { path: '/t/:typeId', element: <Browse /> },
  { path: '/r/:id', element: <RecordView /> },
  { path: '/r/:id/edit', element: <RecordForm /> },
  { path: '/new/:typeId', element: <RecordForm /> },
  { path: '/customize', element: <Customize /> },
  { path: '/settings', element: <Settings /> },
  { path: '*', element: <Lost /> },
] }]);
// Keeps a copy of the app on the device so it opens offline.
if (import.meta.env.PROD) navigator.serviceWorker?.register('./sw.js').catch(console.error);

createRoot(document.getElementById('root')).render(<StoreProvider><UiProvider><RouterProvider router={router} /></UiProvider></StoreProvider>);
