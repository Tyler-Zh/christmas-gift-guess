import HostApp from './HostApp.jsx';
import PlayerApp from './PlayerApp.jsx';

export default function App() {
  const host = window.location.pathname.replace(/\/$/, '') === '/host';
  return host ? <HostApp /> : <PlayerApp />;
}
