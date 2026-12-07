/* Settings tabs, shared by the server page (?tab=) and the client screen. */
export const SETTINGS_TABS = [
  { value: 'profile', label: 'Store profile' },
  { value: 'rental', label: 'Rental rules' },
  { value: 'tax', label: 'Tax and currency' },
  { value: 'invoice', label: 'Invoice' },
  { value: 'categories', label: 'Categories' },
  { value: 'kiosk', label: 'Kiosk' },
  { value: 'whatsapp', label: 'WhatsApp' },
  { value: 'emails', label: 'Email templates' },
] as const;
export type SettingsTab = (typeof SETTINGS_TABS)[number]['value'];
