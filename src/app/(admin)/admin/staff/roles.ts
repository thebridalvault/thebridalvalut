/* Role choices shared by the invite form and the change-role dialog. */
export const ROLE_OPTIONS = [
  { value: 'staff' as const, label: 'Staff', description: 'POS: sales, rentals, pickups and returns. No settings, reports or money totals.' },
  { value: 'admin' as const, label: 'Admin', description: 'Everything, including staff, settings, prices and reports.' },
];
