import { useState } from 'react';
import { useAuth } from '../context/AuthContext';
import CountrySheet from './CountrySheet';

/**
 * Asks the residence country once per session while `user.country` is explicitly null.
 * Mounted once under the authenticated navigator, so "Más tarde" lasts until the next login.
 */
export default function CountryPrompt() {
  const { user, updateCountry } = useAuth();
  const [dismissed, setDismissed] = useState(false);

  const visible = user?.country === null && !dismissed;

  const onContinue = async (code: string | null) => {
    if (code) await updateCountry(code);
    setDismissed(true);
  };

  return (
    <CountrySheet
      visible={visible}
      dismissLabel="Más tarde"
      onContinue={onContinue}
      onDismiss={() => setDismissed(true)}
    />
  );
}
