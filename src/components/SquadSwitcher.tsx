import { useSquadConfig } from '@/hooks/useSquadConfig';
import { useMultisigData } from '@/hooks/useMultisigData';
import { useSquadLookup } from '@/hooks/useServices';
import { pathForSquad } from '@/lib/squadPath';
import { SavedSquad } from '../types/squad';
import { Button } from './ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from './ui/dropdown-menu';
import { ChevronDown, Plus, Check, Trash2, Copy, Users } from 'lucide-react';
import { useNavigate, useLocation } from 'react-router-dom';
import { VaultSelector } from './VaultSelector';
import { toast } from 'sonner';

export const SquadSwitcher = () => {
  const { squads, removeSquad, selectSquad } = useSquadConfig();
  const { multisigAddress, multisigVault } = useMultisigData();
  const { data: lookup } = useSquadLookup();
  const navigate = useNavigate();
  const location = useLocation();

  // The squad on screen. A link can open one that is not saved.
  const currentSquad = squads.find((squad: SavedSquad) => squad.address === multisigAddress);
  const isSquad = lookup?.status === 'found';

  const handleSelectSquad = (address: string) => {
    selectSquad.mutate(address);
    navigate(pathForSquad(location.pathname, address));
  };

  const handleRemoveSquad = (address: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (confirm('Are you sure you want to remove this squad?')) {
      removeSquad.mutate(address);
    }
  };

  const handleNewSquad = () => {
    selectSquad.mutate(null);
    navigate('/');
  };

  // Display label or address
  const getDisplayText = () => {
    if (!multisigAddress) return 'Select Squad';
    // If squad has a custom name, show it, otherwise show truncated address
    if (currentSquad?.name && !currentSquad.name.startsWith('Squad ')) {
      return currentSquad.name;
    }
    return `${multisigAddress.slice(0, 6)}...${multisigAddress.slice(-6)}`;
  };

  const handleCopyVaultAddress = () => {
    if (multisigVault) {
      navigator.clipboard.writeText(multisigVault.toBase58());
      toast.success('Vault address copied to clipboard');
    }
  };

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <label className="flex items-center gap-2 px-3 text-xs font-medium text-muted-foreground">
          <Users className="h-3.5 w-3.5" />
          Multisig Account{multisigAddress && !currentSquad && ' (not saved)'}
        </label>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" className="w-full justify-between bg-background/50 hover:bg-accent">
              <span
                className={`truncate ${!currentSquad || currentSquad.name?.startsWith('Squad ') ? 'font-mono text-sm' : ''}`}
              >
                {getDisplayText()}
              </span>
              <ChevronDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
            </Button>
          </DropdownMenuTrigger>
      <DropdownMenuContent className="w-[250px]">
        {squads.length > 0 && (
          <>
            {squads.map((squad: SavedSquad) => (
              <DropdownMenuItem
                key={squad.address}
                onClick={() => handleSelectSquad(squad.address)}
                className="group flex items-center justify-between"
              >
                <div className="flex min-w-0 flex-1 items-center">
                  {multisigAddress === squad.address && (
                    <Check className="mr-2 h-4 w-4 shrink-0" />
                  )}
                  <div className="min-w-0 flex-1">
                    {squad.name && !squad.name.startsWith('Squad ') ? (
                      <>
                        <div className="truncate font-medium">{squad.name}</div>
                        <div className="truncate text-xs text-muted-foreground">
                          {squad.address.slice(0, 4)}...{squad.address.slice(-4)}
                        </div>
                      </>
                    ) : (
                      <div className="truncate font-mono text-sm">
                        {squad.address.slice(0, 6)}...{squad.address.slice(-6)}
                      </div>
                    )}
                  </div>
                </div>
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-6 w-6 p-0 opacity-0 transition-opacity hover:text-destructive group-hover:opacity-100"
                  onClick={(e) => handleRemoveSquad(squad.address, e)}
                >
                  <Trash2 className="h-3 w-3" />
                </Button>
              </DropdownMenuItem>
            ))}
            <DropdownMenuSeparator />
          </>
        )}
        <DropdownMenuItem onClick={handleNewSquad}>
          <Plus className="mr-2 h-4 w-4" />
          Enter New Squad
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
      </div>
      {isSquad && <VaultSelector />}
      {isSquad && multisigVault && (
        <div className="space-y-2">
          <label className="flex items-center gap-2 px-3 text-xs font-medium text-muted-foreground">
            <Copy className="h-3.5 w-3.5" />
            Vault Address
          </label>
          <div className="rounded-lg border bg-muted/50 p-2">
            <div className="flex items-center justify-between">
              <span className="font-mono text-xs">
                {multisigVault.toBase58().slice(0, 6)}...{multisigVault.toBase58().slice(-6)}
              </span>
              <Button
                size="sm"
                variant="ghost"
                className="h-6 w-6 p-0"
                onClick={handleCopyVaultAddress}
                title="Copy vault address"
              >
                <Copy className="h-3 w-3" />
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
