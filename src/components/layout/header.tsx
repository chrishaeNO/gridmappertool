'use client';

import { Download, Grid2X2, LayoutDashboard, Loader2, LogOut, MoreHorizontal, Plus, Save, Share2, User, Cloud, PanelLeft } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { useAuth } from '@/contexts/auth-context';
import type { GridMapperProps } from '@/components/grid-mapper';
import type { Dispatch, SetStateAction } from 'react';
import UserAvatar from '@/components/user-avatar';
import Link from 'next/link';

type HeaderProps = {
  onSignIn?: () => void;
  onExport?: () => void;
  onShare?: () => void;
  onSave?: () => void;
  onNewMap?: () => void;
  onOneDriveIntegration?: () => void;
  onTeamsIntegration?: () => void;
  onGoogleDriveIntegration?: () => void;
  hasImage: boolean;
  onImageUpload?: (file: File) => void;
  gridMapperProps?: Omit<GridMapperProps, 'imageSrc' | 'imageDimensions' | 'onImageUpload' | 'onImageLoad' | 'gridOffset'>;
  isMobileSheetOpen?: boolean;
  setMobileSheetOpen?: Dispatch<SetStateAction<boolean>>;
  onMobileControlsToggle?: () => void;
  showReferencePoints?: boolean;
  onToggleReferencePoints?: (enabled: boolean) => void;
  currentEditId?: string | null;
  imageZoom?: number;
  onZoomChange?: (zoom: number) => void;
  onFitToScreen?: () => void;
  referenceColors?: { top: string; right: string; bottom: string; left: string };
  onReferenceColorsChange?: (colors: { top: string; right: string; bottom: string; left: string }) => void;
  busy?: boolean;
  saveStatus?: string;
};

export default function Header({ onSignIn, onExport, onShare, onSave, onNewMap, onOneDriveIntegration, onTeamsIntegration, onGoogleDriveIntegration, hasImage, gridMapperProps, currentEditId, onMobileControlsToggle, busy, saveStatus }: HeaderProps) {
  const { user, logout } = useAuth();
  return (
    <header className="relative z-20 flex h-[72px] shrink-0 items-center justify-between gap-3 border-b bg-card px-4 md:px-6">
      <div className="flex min-w-0 items-center gap-3">
        <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-slate-900 text-white"><Grid2X2 className="h-5 w-5" /></div>
        <div className="min-w-0"><h1 className="text-lg font-bold tracking-tight text-foreground">GridMapper<span className="ml-2 hidden align-middle text-[9px] font-semibold uppercase tracking-[.15em] text-muted-foreground xl:inline">Operative kart</span></h1><p className="max-w-[180px] truncate text-xs text-muted-foreground md:max-w-[280px]">{gridMapperProps?.mapName && hasImage ? gridMapperProps.mapName : 'Oversikt når det gjelder'}</p></div>
        {saveStatus && <span role="status" className={`hidden items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] sm:flex ${saveStatus === 'Lagret' ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}>{busy && <Loader2 className="h-3 w-3 animate-spin" />}{saveStatus}</span>}
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {onNewMap && <Button variant="ghost" size="sm" className="hidden lg:inline-flex" disabled={busy} onClick={onNewMap}><Plus className="mr-1.5 h-4 w-4" />Nytt kart</Button>}
        {onSave && <Button variant="outline" className="hidden md:inline-flex" onClick={onSave} disabled={!hasImage || busy}><Save className="mr-2 h-4 w-4" />Lagre</Button>}
        {onShare && <Button variant="outline" className="hidden md:inline-flex" onClick={onShare} disabled={!hasImage || busy}><Share2 className="mr-2 h-4 w-4" />Del kart</Button>}
        {onMobileControlsToggle && hasImage && <Button variant="outline" size="icon" className="md:hidden" aria-label="Tilpass kartet" onClick={onMobileControlsToggle}><PanelLeft className="h-4 w-4" /></Button>}
        {onExport && <Button onClick={onExport} disabled={!hasImage || busy} className="px-3 sm:px-4"><Download className="h-4 w-4 sm:mr-2" /><span className="hidden sm:inline">Eksporter</span><span className="sr-only sm:hidden">Eksporter kartet</span></Button>}
        {(onGoogleDriveIntegration || onOneDriveIntegration || onTeamsIntegration) && <DropdownMenu><DropdownMenuTrigger asChild><Button variant="ghost" size="icon" aria-label="Flere lagringsvalg" disabled={!hasImage || busy}><MoreHorizontal className="h-5 w-5" /></Button></DropdownMenuTrigger><DropdownMenuContent align="end"><DropdownMenuLabel>Lagre og dele</DropdownMenuLabel>{onGoogleDriveIntegration && <DropdownMenuItem onClick={onGoogleDriveIntegration}><Cloud className="mr-2 h-4 w-4" />Google Drive</DropdownMenuItem>}{onOneDriveIntegration && <DropdownMenuItem onClick={onOneDriveIntegration}><Cloud className="mr-2 h-4 w-4" />OneDrive · valgt kartdel</DropdownMenuItem>}{onTeamsIntegration && <DropdownMenuItem onClick={onTeamsIntegration}><Share2 className="mr-2 h-4 w-4" />Microsoft Teams</DropdownMenuItem>}</DropdownMenuContent></DropdownMenu>}
        {user ? <DropdownMenu><DropdownMenuTrigger asChild><Button variant="ghost" size="icon" className="rounded-full" aria-label="Brukermeny"><UserAvatar /></Button></DropdownMenuTrigger><DropdownMenuContent align="end" className="w-56"><DropdownMenuLabel className="truncate">{user.name || user.email}</DropdownMenuLabel><DropdownMenuSeparator /><DropdownMenuItem asChild><Link href={currentEditId ? `/dashboard?from=${currentEditId}` : '/dashboard'}><LayoutDashboard className="mr-2 h-4 w-4" />Mine kart</Link></DropdownMenuItem><DropdownMenuItem asChild><Link href="/profile"><User className="mr-2 h-4 w-4" />Profil</Link></DropdownMenuItem><DropdownMenuSeparator /><DropdownMenuItem onClick={() => void logout()}><LogOut className="mr-2 h-4 w-4" />Logg ut</DropdownMenuItem></DropdownMenuContent></DropdownMenu> : onSignIn ? <Button variant="ghost" className="hidden md:inline-flex" onClick={onSignIn}>Logg inn</Button> : <Button asChild variant="ghost" className="hidden md:inline-flex"><Link href="/login">Logg inn</Link></Button>}
      </div>
    </header>
  );
}
