import { Button } from './ui/button';
import { Input } from './ui/input';
import { Member, createMultisig } from '@/lib/createSquad';
import { Keypair, PublicKey } from '@solana/web3.js';
import { useWallet } from '@solana/wallet-adapter-react';
import { CheckSquare, Copy, ExternalLink, PlusCircleIcon, XIcon } from 'lucide-react';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from './ui/select';
import { toast } from 'sonner';
import { isPublickey } from '@/lib/isPublickey';
import { ValidationRules, useSquadForm } from '@/lib/hooks/useSquadForm';
import { useMultisigData } from '@/hooks/useMultisigData';
import { useSquadConfig } from '@/hooks/useSquadConfig';
import { signSendAndConfirmV0 } from '@/lib/transaction/signSendAndConfirm';
import { toastSteps } from '@/lib/transaction/toastSteps';
import { Link } from 'react-router-dom';

interface MemberAddresses {
  count: number;
  memberData: Member[];
}

interface CreateSquadFormData {
  members: MemberAddresses;
  threshold: number;
  rentCollector: string;
  configAuthority: string;
  createKey: string;
}

export default function CreateSquadForm({}: {}) {
  const wallet = useWallet();
  const { publicKey, connected } = wallet;

  const { connection, programId } = useMultisigData();
  const { addSquad } = useSquadConfig();
  const validationRules = getValidationRules();

  const { formState, handleChange, handleAddMember, onSubmit } = useSquadForm<{
    signature: string;
    multisig: string;
  }>(
    {
      threshold: 1,
      rentCollector: '',
      configAuthority: '',
      createKey: '',
      members: {
        count: 0,
        memberData: [],
      },
    },
    validationRules
  );

  async function submitHandler() {
    if (!connected) throw new Error('Please connect your wallet.');
    if (!wallet.signTransaction) throw new Error('Wallet does not support transaction signing');

    // Field errors do not disable the button, and fields never edited have none yet.
    for (const [field, validate] of Object.entries(validationRules)) {
      const error = await validate(formState.values[field]);
      if (error) throw new Error(error);
    }

    const createKey = Keypair.generate();

    const { instruction, multisig } = await createMultisig(
      connection,
      publicKey!,
      formState.values.members.memberData,
      formState.values.threshold,
      createKey.publicKey,
      formState.values.rentCollector,
      formState.values.configAuthority,
      programId.toBase58()
    );

    // Priority fee, sized compute budget, fresh blockhash, sign, then rebroadcast
    // until confirmed or expired. Throws with a message that says whether it landed.
    // The create key signs first, then the wallet, to avoid "Plugin Closed" errors.
    const signature = await signSendAndConfirmV0(connection, wallet, [instruction], {
      label: 'CreateSquad',
      signers: [createKey],
      onStep: toastSteps({}, 'create'),
    });

    // Select it too: the success message says that the new squad is the active one.
    addSquad.mutate({ address: multisig.toBase58(), name: '', select: true });

    return { signature, multisig: multisig.toBase58() };
  }

  return (
    <>
      <div className="mb-6 grid grid-cols-8 gap-4">
        <div className="col-span-6 flex-col space-y-2">
          <label htmlFor="members" className="font-medium">
            Members <span className="text-red-600">*</span>
          </label>
          {formState.values.members.memberData.map((member: Member, i: number) => (
            <div key={i} className="grid grid-cols-4 items-center gap-2">
              <div className="relative col-span-3">
                <Input
                  defaultValue={member.key ? member.key.toBase58() : ''}
                  placeholder={`Member key ${i + 1}`}
                  onChange={(e) => {
                    handleChange('members', {
                      count: formState.values.members.count,
                      memberData: formState.values.members.memberData.map(
                        (member: Member, index: number) => {
                          if (index === i) {
                            let newKey = null;
                            try {
                              if (
                                isPublickey(e.target.value) &&
                                PublicKey.isOnCurve(e.target.value)
                              ) {
                                newKey = new PublicKey(e.target.value);
                              }
                            } catch (error) {
                              console.error('Invalid public key input:', error);
                            }
                            return {
                              ...member,
                              key: newKey,
                            };
                          }
                          return member;
                        }
                      ),
                    });
                  }}
                />
                {i > 0 && (
                  <XIcon
                    onClick={() => {
                      handleChange('members', {
                        count: formState.values.members.count,
                        memberData: formState.values.members.memberData.filter(
                          (_: Member, index: number) => index !== i
                        ),
                      });
                    }}
                    className="absolute inset-y-3 right-2 h-4 w-4 text-zinc-400 hover:text-zinc-600"
                  />
                )}
              </div>
              <Select
                defaultValue={member.permissions.mask.toString()}
                onValueChange={(e: any) => {
                  handleChange('members', {
                    count: formState.values.members.count,
                    memberData: formState.values.members.memberData.map(
                      (member: Member, index: number) => {
                        if (index === i) {
                          return {
                            ...member,
                            permissions: {
                              mask: Number(e),
                            },
                          };
                        }
                        return member;
                      }
                    ),
                  });
                }}
              >
                <SelectTrigger className="col-span-1">
                  <SelectValue placeholder="Select permissions" />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    <SelectItem value="0">None</SelectItem>
                    <SelectItem value="1">Proposer</SelectItem>
                    <SelectItem value="2">Voter</SelectItem>
                    <SelectItem value="4">Executor</SelectItem>
                    <SelectItem value="7">All</SelectItem>
                  </SelectGroup>
                </SelectContent>
              </Select>
            </div>
          ))}
          <button
            onClick={(e) => handleAddMember(e)}
            className="mt-2 flex items-center gap-1 text-zinc-400 hover:text-zinc-600"
          >
            <PlusCircleIcon className="w-4" />
            <p className="text-sm">Add Address</p>
          </button>
          {formState.errors.members && (
            <div className="mt-1.5 text-xs text-red-500">{formState.errors.members}</div>
          )}
        </div>
        <div className="col-span-4 flex-col space-y-2">
          <label htmlFor="threshold" className="font-medium">
            Threshold <span className="text-red-600">*</span>
          </label>
          <Input
            type="number"
            placeholder="Approval threshold for execution"
            defaultValue={formState.values.threshold}
            onChange={(e) => handleChange('threshold', parseInt(e.target.value))}
            className=""
          />
          {formState.errors.threshold && (
            <div className="mt-1.5 text-xs text-red-500">{formState.errors.threshold}</div>
          )}
        </div>
        <div className="col-span-4 flex-col space-y-2">
          <label htmlFor="rentCollector" className="font-medium">
            Rent Collector
          </label>
          <Input
            type="text"
            placeholder="Optional rent collector"
            defaultValue={formState.values.rentCollector}
            onChange={(e) => handleChange('rentCollector', e.target.value)}
            className=""
          />
          {formState.errors.rentCollector && (
            <div className="mt-1.5 text-xs text-red-500">{formState.errors.rentCollector}</div>
          )}
        </div>
        <div className="col-span-4 flex-col space-y-2">
          <label htmlFor="configAuthority" className="font-medium">
            Config Authority
          </label>
          <Input
            type="text"
            placeholder="Optional config authority"
            defaultValue={formState.values.configAuthority}
            onChange={(e) => handleChange('configAuthority', e.target.value)}
            className=""
          />
          {formState.errors.configAuthority && (
            <div className="mt-1.5 text-xs text-red-500">{formState.errors.configAuthority}</div>
          )}
        </div>
      </div>
      <Button
        onClick={() =>
          toast.promise(onSubmit(submitHandler), {
            id: 'create',
            duration: 10000,
            loading: 'Building Transaction...',
            success: (res) => (
              <div className="flex w-full items-center justify-between">
                <div className="flex items-center gap-4">
                  <CheckSquare className="h-4 w-4 text-green-600" />
                  <div className="flex flex-col space-y-0.5">
                    <p className="font-semibold">
                      Squad Created:{' '}
                      <span className="font-normal">
                        {res.multisig.slice(0, 4) + '...' + res.multisig.slice(-4)}
                      </span>
                    </p>
                    <p className="font-light">Your new Squad has been set as active.</p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Copy
                    onClick={() => {
                      navigator.clipboard.writeText(res.multisig);
                      toast.success('Copied address!');
                    }}
                    className="h-4 w-4 hover:text-stone-500"
                  />
                  <Link
                    to={`https://explorer.x1.xyz/address/${res.multisig}`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    <ExternalLink className="h-4 w-4 hover:text-stone-500" />
                  </Link>
                </div>
              </div>
            ),
            error: (e) => `Failed to create squad: ${e}`,
          })
        }
      >
        Create Squad
      </Button>
    </>
  );
}

function getValidationRules(): ValidationRules {
  return {
    threshold: async (value: number) => {
      if (value < 1) return 'Threshold must be greater than 0';
      return null;
    },
    rentCollector: async (value: string) => {
      const valid = !value || isPublickey(value);
      if (!valid) return 'Rent collector must be a valid public key';
      return null;
    },
    configAuthority: async (value: string) => {
      const valid = !value || isPublickey(value);
      if (!valid) return 'Config authority must be a valid public key';
      return null;
    },
    members: async (value: { count: number; memberData: Member[] }) => {
      if (value.count < 1) return 'At least one member is required';

      const valid = await Promise.all(
        value.memberData.map(async (member) => {
          if (member.key == null) return 'Invalid Member Key';
          const valid = isPublickey(member.key.toBase58());
          if (!valid) return 'Invalid Member Key';
          return null;
        })
      );

      if (valid.includes('Invalid Member Key')) {
        let index = valid.findIndex((v) => v === 'Invalid Member Key');
        return `Member ${index + 1} is invalid`;
      }

      return null;
    },
  };
}
