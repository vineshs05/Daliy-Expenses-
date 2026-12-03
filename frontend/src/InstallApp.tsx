import { useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import { Modal } from './components';

type InstallEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
};

export function InstallApp() {
  const [prompt, setPrompt] = useState<InstallEvent | null>(null);
  const [guide, setGuide] = useState(false);
  const [installed, setInstalled] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const display = window.matchMedia('(display-mode: standalone)');
    const sync = () => setInstalled(display.matches || Boolean((navigator as Navigator & { standalone?: boolean }).standalone));
    const ready = (event: Event) => { event.preventDefault(); setPrompt(event as InstallEvent); };
    const done = () => { setInstalled(true); setPrompt(null); setGuide(false); };
    sync();
    display.addEventListener('change', sync);
    window.addEventListener('beforeinstallprompt', ready);
    window.addEventListener('appinstalled', done);
    return () => {
      display.removeEventListener('change', sync);
      window.removeEventListener('beforeinstallprompt', ready);
      window.removeEventListener('appinstalled', done);
    };
  }, []);
  async function install() {
    if (!prompt) { setGuide(true); return; }
    setBusy(true);
    try {
      await prompt.prompt();
      const choice = await prompt.userChoice;
      if (choice.outcome === 'accepted') setGuide(false);
    } catch { setGuide(true); }
    finally { setPrompt(null); setBusy(false); }
  }
  if (installed) return null;
  return <>
    <button className="button install-app" onClick={install} disabled={busy}><Download size={17} />{busy ? 'Opening…' : 'Install app'}</button>
    {guide && <Modal title="SmartSpend on your phone" close={() => setGuide(false)}>
      <p className="muted">Keep your money a tap away. Add SmartSpend to your home screen, then open it like an app.</p>
      <div className="install-instructions">
        <h3>Android · Chrome</h3>
        <p>Open this website in Chrome and sign in. Tap the browser’s three-dot menu, then <strong>Add to Home screen</strong> or <strong>Install app</strong>. Confirm the installation.</p>
        <h3>iPhone · Safari</h3>
        <p>Open this website in Safari and sign in. Tap <strong>Share → Add to Home Screen</strong>. Keep <strong>Open as Web App</strong> enabled if shown, then tap <strong>Add</strong>.</p>
        <h3>Ready for your next expense</h3>
        <p>Open the SmartSpend icon and tap <strong>Add expense</strong>. On supported Android launchers, press and hold the icon for an Add expense shortcut.</p>
        <p className="muted">An internet connection is needed to sign in and save expenses. You may need to sign in again the first time you open the installed app.</p>
      </div>
      <button className="button primary" onClick={() => setGuide(false)}>Got it</button>
    </Modal>}
  </>;
}
