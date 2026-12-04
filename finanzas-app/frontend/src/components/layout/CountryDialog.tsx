import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import Modal from '../ui/Modal';
import { Select } from '../ui/Select';
import { useAuthStore } from '../../store/auth.store';
import { COUNTRY_OPTIONS, OTHER_COUNTRY, saveCountry } from '../../lib/countries';

export const COUNTRY_DISMISSED_KEY = 'country-dialog-dismissed';

/** Asks once per session where the user lives while `user.country` is explicitly null. */
export default function CountryDialog() {
  const user = useAuthStore(s => s.user);
  const [dismissed, setDismissed] = useState(true);
  const [choice, setChoice] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setDismissed(sessionStorage.getItem(COUNTRY_DISMISSED_KEY) === '1');
  }, []);

  const dismiss = () => {
    sessionStorage.setItem(COUNTRY_DISMISSED_KEY, '1');
    setDismissed(true);
  };

  const handleContinue = async () => {
    if (!choice || choice === OTHER_COUNTRY) { dismiss(); return; }
    setSaving(true);
    try {
      await saveCountry(choice);
      dismiss();
    } catch (err: any) {
      toast.error(err?.response?.data?.message ?? 'No se pudo guardar tu país');
    } finally {
      setSaving(false);
    }
  };

  if (user?.country !== null || dismissed) return null;

  return (
    <Modal isOpen onClose={dismiss} title="¿Dónde resides?" size="sm">
      <div className="space-y-4">
        <p className="text-sm text-on-surface-variant">
          Mostramos solo lo que necesitas según tu país. Puedes cambiarlo en Configuración.
        </p>
        <Select
          label="País"
          value={choice}
          onChange={e => setChoice(e.target.value)}
          placeholder="— Elegir un país —"
        >
          {COUNTRY_OPTIONS.map(c => <option key={c.code} value={c.code}>{c.label}</option>)}
          <option value={OTHER_COUNTRY}>Otro país</option>
        </Select>
        <div className="flex justify-end gap-3 pt-2">
          <button type="button" onClick={dismiss} className="btn-secondary">Más tarde</button>
          <button type="button" onClick={handleContinue} disabled={!choice || saving} className="btn-primary disabled:opacity-50">
            {saving ? '...' : 'Continuar'}
          </button>
        </div>
      </div>
    </Modal>
  );
}
