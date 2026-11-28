'use client';

import { lazyComponent } from '@/components/lazy';
import { PanelSkeleton } from './shared';

/*
 * The report tabs other than Revenue are their own chunks (D-94), fetched when the page
 * mounts or a tab is pointed at, so opening Reports only waits for the first one.
 */
export const ItemsPanel = lazyComponent(() => import('./ItemsPanel').then((m) => m.ItemsPanel), () => <PanelSkeleton label="items" />);
export const BalancesPanel = lazyComponent(() => import('./BalancesPanel').then((m) => m.BalancesPanel), () => <PanelSkeleton label="balances" />);
export const OverduePanel = lazyComponent(() => import('./OverduePanel').then((m) => m.OverduePanel), () => <PanelSkeleton label="overdue returns" />);
export const StaffPanel = lazyComponent(() => import('./StaffPanel').then((m) => m.StaffPanel), () => <PanelSkeleton label="staff performance" />);

export const preloadPanels = () => Promise.all([ItemsPanel.preload(), BalancesPanel.preload(), OverduePanel.preload(), StaffPanel.preload()]);
