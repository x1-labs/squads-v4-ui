/**
 * Central registry for all program registrations
 * Add new programs here to register their IDLs, summaries, and tags
 */

import { registry } from './lib/registry';
import { XntTransferSummary } from './components/instructions/summaries/XntTransferSummary';
import { SplTransferSummary } from './components/instructions/summaries/SplTransferSummary';
import { TokenMintSummary } from './components/instructions/summaries/TokenMintSummary';
import { MemoSummary } from './components/instructions/summaries/MemoSummary';
import { StakePoolDepositSummary } from './components/instructions/summaries/StakePoolDepositSummary';
import { StakePoolWithdrawSummary } from './components/instructions/summaries/StakePoolWithdrawSummary';
import { DelegateStakeSummary } from './components/instructions/summaries/DelegateStakeSummary';
import { DeactivateStakeSummary } from './components/instructions/summaries/DeactivateStakeSummary';
import { WithdrawStakeSummary } from './components/instructions/summaries/WithdrawStakeSummary';
import { SplitStakeSummary } from './components/instructions/summaries/SplitStakeSummary';
import { MergeStakeSummary } from './components/instructions/summaries/MergeStakeSummary';
import { InitializeStakeSummary } from './components/instructions/summaries/InitializeStakeSummary';
import { CreateAccountWithSeedSummary } from './components/instructions/summaries/CreateAccountWithSeedSummary';
import { UpdateCommissionSummary } from './components/instructions/summaries/UpdateCommissionSummary';
import { VoteWithdrawSummary } from './components/instructions/summaries/VoteWithdrawSummary';
import { VoteAuthorizeSummary } from './components/instructions/summaries/VoteAuthorizeSummary';
import { VoteInitializeSummary } from './components/instructions/summaries/VoteInitializeSummary';
import { StakeAuthorizeSummary } from './components/instructions/summaries/StakeAuthorizeSummary';
import { StakeLockupSummary } from './components/instructions/summaries/StakeLockupSummary';
import { ProgramUpgradeSummary } from './components/instructions/summaries/ProgramUpgradeSummary';
import {
  BridgeInV2Summary,
  BridgeOutSummary,
  BridgeClaimSummary,
  BridgeRegisterTokenSummary,
  BridgeDeregisterTokenSummary,
  BridgeUpdateTokenRegistrySummary,
  BridgeSetTokenFeesSummary,
  BridgeSetWhaleLimitsSummary,
  BridgeInitializeVaultSummary,
  BridgeSetVaultBalanceSummary,
  BridgeTransferMintAuthoritySummary,
  BridgeMigrateTokenRegistrySummary,
  BridgeInitializeSummary,
  BridgeSetFeesSummary,
  BridgeSetChainIdSummary,
  BridgeTransferAdminSummary,
  BridgePauseSummary,
  BridgeUnpauseSummary,
  BridgeInitializeRolesSummary,
  BridgeSetRoleSummary,
  BridgeSetV1DisabledSummary,
  BridgeMigrateConfigSummary,
  BridgeSetGuardiansV2Summary,
  BridgeInitializeGuardianSetV2Summary,
  BridgePostSignaturesSummary,
  BridgeCloseSignatureSetSummary,
  BridgeSetTokenPauseSummary,
  BridgeSetTokenLimitsSummary,
  BridgeInitializeRecoveryPolicySummary,
  BridgeSetRecoveryModeSummary,
  BridgeCancelInboundSummary,
  BridgePostCancellationSignaturesSummary,
  BridgeReverseOutgoingSummary,
  BridgeSetManualReviewSummary,
  BridgeSetDelayedReleaseMaturitySummary,
  BridgeReleaseDelayedInboundSummary,
  BridgeSettleDelayedSummary,
} from './components/instructions/summaries/warp-bridge';
import {
  DelegationUpdateConfigSummary,
  DelegationCreateValidatorSummary,
  DelegationApplyValidatorSummary,
  DelegationApproveValidatorSummary,
  DelegationRejectValidatorSummary,
  DelegationRemoveValidatorSummary,
  DelegationWithdrawValidatorSummary,
  DelegationUpdateValidatorStatusSummary,
  DelegationUpdateValidatorCriteriaSummary,
  DelegationUpdateValidatorMultiplierSummary,
  DelegationUpdateValidatorRemovalScoreSummary,
  DelegationUpdateStakeChangeEpochSummary,
  DelegationInitializeConfigSummary,
  DelegationTransferAuthoritySummary,
  DelegationUpdateBotAuthoritySummary,
  DelegationUpdateReviewerAuthoritySummary,
  DelegationInitializeClusterInfoSummary,
  DelegationUpdateClusterInfoSummary,
  DelegationSetClusterEpochSummary,
  DelegationAcquireEpochLockSummary,
  DelegationReleaseEpochLockSummary,
  DelegationForceReleaseLockSummary,
} from './components/instructions/summaries/delegation';
import {
  VestingInitializeTreasurySummary,
  VestingPauseSummary,
  VestingTransferAdminSummary,
  VestingActivateClaimsSummary,
  VestingCreateGrantSummary,
  VestingCancelGrantSummary,
  VestingReplaceBeneficiarySummary,
  VestingClaimSummary,
} from './components/instructions/summaries/vesting';
import { DELEGATION_PROGRAM_ID_LIST } from './lib/delegation/accounts';
import { VESTING_PROGRAM_ID_LIST } from './lib/vesting/pdas';
import { WARP_BRIDGE_PROGRAM_ID } from './lib/warpBridge/accounts';
import { BURN_LEDGER_PROGRAM_ID } from './lib/burnLedger/values';
import { BurnLedgerBurnSummary } from './components/instructions/summaries/BurnLedgerBurnSummary';

// Import IDLs
import squadsV4Idl from './lib/idls/squads-v4.json';
import delegationProgramIdl from './lib/idls/delegation_program.json';
import tokenProgramIdl from './lib/idls/token_program.json';
import stakePoolIdl from './lib/idls/stake_pool.json';
import warpBridgeIdl from './lib/idls/warp_bridge.json';
import vestingIdl from './lib/idls/vesting.json';
import burnLedgerIdl from './lib/idls/burn_ledger.json';
import { getNativeSymbol } from '@/lib/network';
import { getRpcUrl } from '@/hooks/useSettings';
// Stake program IDL is registered but uses custom parsing

// ============================================
// System Program
// ============================================
/**
 * Transaction tags are baked in when this module first loads, so unlike the
 * summary components they cannot follow a mid-session RPC change. That is fine
 * in practice: the network switcher navigates to a different origin, which
 * reloads the bundle.
 */
const NATIVE_SYMBOL = getNativeSymbol(getRpcUrl());

registry.register({
  programId: '11111111111111111111111111111111',
  name: 'System Program',
  instructions: {
    Transfer: {
      summary: XntTransferSummary,
      tags: { label: `${NATIVE_SYMBOL} Transfer`, color: 'purple', variant: 'subtle' },
    },
    CreateAccount: {
      tags: { label: 'Create Account', color: 'blue', variant: 'subtle' },
    },
    'Create Account With Seed': {
      summary: CreateAccountWithSeedSummary,
      tags: { label: 'Create Account', color: 'blue', variant: 'subtle' },
    },
    Allocate: {
      tags: { label: 'Allocate', color: 'gray', variant: 'subtle' },
    },
  },
});

// ============================================
// BPF Upgradeable Loader
// ============================================
registry.register({
  programId: 'BPFLoaderUpgradeab1e11111111111111111111111',
  name: 'BPF Upgradeable Loader',
  instructions: {
    Upgrade: {
      summary: ProgramUpgradeSummary,
      tags: { label: 'Program Upgrade', color: 'purple', variant: 'subtle' },
    },
    'Set Authority': {
      tags: { label: 'Set Authority', color: 'blue', variant: 'subtle' },
    },
    'Initialize Buffer': {
      tags: { label: 'Initialize Buffer', color: 'gray', variant: 'subtle' },
    },
    'Deploy Program': {
      tags: { label: 'Deploy Program', color: 'green', variant: 'subtle' },
    },
    Close: {
      tags: { label: 'Close', color: 'red', variant: 'subtle' },
    },
    'Extend Program': {
      tags: { label: 'Extend Program', color: 'cyan', variant: 'subtle' },
    },
  },
});

registry.register({
  programId: 'Vote111111111111111111111111111111111111111',
  name: 'Vote Program',
  instructions: {
    updateCommission: {
      summary: UpdateCommissionSummary,
      tags: { label: 'Update Commission', color: 'purple', variant: 'subtle' },
    },
    withdraw: {
      summary: VoteWithdrawSummary,
      tags: { label: 'Withdraw Rewards', color: 'green', variant: 'subtle' },
    },
    authorize: {
      summary: VoteAuthorizeSummary,
      tags: { label: 'Change Authority', color: 'blue', variant: 'subtle' },
    },
    'Authorize Checked': {
      summary: VoteAuthorizeSummary,
      tags: { label: 'Change Authority', color: 'blue', variant: 'subtle' },
    },
    'Authorize With Seed': {
      summary: VoteAuthorizeSummary,
      tags: { label: 'Change Authority', color: 'blue', variant: 'subtle' },
    },
    'Authorize Checked With Seed': {
      summary: VoteAuthorizeSummary,
      tags: { label: 'Change Authority', color: 'blue', variant: 'subtle' },
    },
    'Initialize Account': {
      summary: VoteInitializeSummary,
      tags: { label: 'Create Vote Account', color: 'blue', variant: 'subtle' },
    },
    'Update Validator Identity': {
      tags: { label: 'Update Identity', color: 'purple', variant: 'subtle' },
    },
  },
});

// ============================================
// Stake Program
// ============================================
registry.register({
  programId: 'Stake11111111111111111111111111111111111111',
  name: 'Stake Program',
  // Note: Stake program uses custom parsing in simpleDecoder.ts
  defaultTags: { label: 'Stake Program', color: 'gray', variant: 'subtle' },
  instructions: {
    Initialize: {
      summary: InitializeStakeSummary,
    },
    'Initialize Checked': {
      summary: InitializeStakeSummary,
    },
    'Delegate Stake': {
      summary: DelegateStakeSummary,
      tags: { label: 'Delegate Stake', color: 'green', variant: 'subtle' },
    },
    Deactivate: {
      summary: DeactivateStakeSummary,
      tags: { label: 'Deactivate Stake', color: 'orange', variant: 'subtle' },
    },
    Withdraw: {
      summary: WithdrawStakeSummary,
      tags: { label: 'Withdraw Stake', color: 'blue', variant: 'subtle' },
    },
    Split: {
      summary: SplitStakeSummary,
      tags: { label: 'Split Stake', color: 'indigo', variant: 'subtle' },
    },
    Authorize: {
      summary: StakeAuthorizeSummary,
      tags: { label: 'Authorize Stake', color: 'purple', variant: 'subtle' },
    },
    'Authorize Checked': {
      summary: StakeAuthorizeSummary,
      tags: { label: 'Authorize Stake', color: 'purple', variant: 'subtle' },
    },
    'Authorize With Seed': {
      summary: StakeAuthorizeSummary,
      tags: { label: 'Authorize Stake', color: 'purple', variant: 'subtle' },
    },
    'Authorize Checked With Seed': {
      summary: StakeAuthorizeSummary,
      tags: { label: 'Authorize Stake', color: 'purple', variant: 'subtle' },
    },
    'Set Lockup': {
      summary: StakeLockupSummary,
      tags: { label: 'Set Lockup', color: 'gray', variant: 'subtle' },
    },
    'Set Lockup Checked': {
      summary: StakeLockupSummary,
      tags: { label: 'Set Lockup', color: 'gray', variant: 'subtle' },
    },
    Merge: {
      summary: MergeStakeSummary,
      tags: { label: 'Merge Stake', color: 'cyan', variant: 'subtle' },
    },
  },
});

// ============================================
// SPL Token Programs
// ============================================
registry.register({
  programId: [
    'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA', // Token Program
    'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb', // Token-2022 Program
  ],
  name: 'SPL Token Program',
  idl: tokenProgramIdl,
  instructions: {
    Transfer: {
      summary: SplTransferSummary,
      tags: { label: 'Token Transfer', color: 'purple', variant: 'subtle' },
    },
    TransferChecked: {
      summary: SplTransferSummary,
      tags: { label: 'Token Transfer', color: 'purple', variant: 'subtle' },
    },
    MintTo: {
      summary: TokenMintSummary,
      tags: { label: 'Mint Tokens', color: 'green', variant: 'subtle' },
    },
    MintToChecked: {
      summary: TokenMintSummary,
      tags: { label: 'Mint Tokens', color: 'green', variant: 'subtle' },
    },
    Burn: {
      tags: { label: 'Burn Tokens', color: 'red', variant: 'subtle' },
    },
    Approve: {
      tags: { label: 'Approve', color: 'blue', variant: 'subtle' },
    },
    Revoke: {
      tags: { label: 'Revoke', color: 'orange', variant: 'subtle' },
    },
    InitializeMint: {
      tags: { label: 'Create Token', color: 'cyan', variant: 'subtle' },
    },
    InitializeAccount: {
      tags: { label: 'Create Token Account', color: 'indigo', variant: 'subtle' },
    },
    CloseAccount: {
      tags: { label: 'Close Account', color: 'gray', variant: 'subtle' },
    },
  },
});

// ============================================
// Squads Multisig V4
// ============================================
// X1 mainnet and Solana use the first ID, X1 testnet the second.
registry.register({
  programId: [
    'SQDS4ep65T869zMMBKyuUq6aD6EgTu8psMjkvj52pCf',
    'DDL3Xp6ie85DXgiPkXJ7abUyS2tGv4CGEod2DeQXQ941',
  ],
  name: 'Squads Multisig V4',
  idl: squadsV4Idl,
  instructions: {
    ConfigTransaction: {
      tags: { label: 'Config Transaction', color: 'blue', variant: 'subtle' },
    },
  },
});

// ============================================
// Delegation Program
// ============================================
// Registered for every network the UI serves — mainnet, testnet and localnet
// each deploy the program under a different ID.
registry.register({
  programId: DELEGATION_PROGRAM_ID_LIST,
  name: 'Delegation Program',
  idl: delegationProgramIdl,
  instructions: {
    // Global configuration
    update_config: {
      summary: DelegationUpdateConfigSummary,
      tags: { label: 'Update Config', color: 'blue', variant: 'subtle' },
    },
    initialize_config: {
      summary: DelegationInitializeConfigSummary,
      tags: { label: 'Initialize Config', color: 'purple', variant: 'subtle' },
    },

    // Validator lifecycle
    create_validator: {
      summary: DelegationCreateValidatorSummary,
      tags: { label: 'Create Validator', color: 'blue', variant: 'subtle' },
    },
    apply_validator: {
      summary: DelegationApplyValidatorSummary,
      tags: { label: 'Apply Validator', color: 'blue', variant: 'subtle' },
    },
    approve_validator: {
      summary: DelegationApproveValidatorSummary,
      tags: { label: 'Approve Validator', color: 'green', variant: 'subtle' },
    },
    reject_validator: {
      summary: DelegationRejectValidatorSummary,
      tags: { label: 'Reject Validator', color: 'red', variant: 'subtle' },
    },
    remove_validator: {
      summary: DelegationRemoveValidatorSummary,
      tags: { label: 'Remove Validator', color: 'red', variant: 'subtle' },
    },
    withdraw_validator: {
      summary: DelegationWithdrawValidatorSummary,
      tags: { label: 'Withdraw Validator', color: 'orange', variant: 'subtle' },
    },
    update_validator_status: {
      summary: DelegationUpdateValidatorStatusSummary,
      tags: { label: 'Update Validator Status', color: 'blue', variant: 'subtle' },
    },
    update_validator_criteria: {
      summary: DelegationUpdateValidatorCriteriaSummary,
      tags: { label: 'Update Criteria', color: 'amber', variant: 'subtle' },
    },
    update_validator_multiplier: {
      summary: DelegationUpdateValidatorMultiplierSummary,
      tags: { label: 'Stake Multiplier', color: 'purple', variant: 'subtle' },
    },
    update_validator_removal_score: {
      summary: DelegationUpdateValidatorRemovalScoreSummary,
      tags: { label: 'Removal Penalty', color: 'amber', variant: 'subtle' },
    },
    update_stake_change_epoch: {
      summary: DelegationUpdateStakeChangeEpochSummary,
      tags: { label: 'Stake Change Epoch', color: 'gray', variant: 'subtle' },
    },

    // Authorities
    transfer_authority: {
      summary: DelegationTransferAuthoritySummary,
      tags: { label: 'Transfer Admin', color: 'red', variant: 'subtle' },
    },
    update_bot_authority: {
      summary: DelegationUpdateBotAuthoritySummary,
      tags: { label: 'Update Bot Authority', color: 'purple', variant: 'subtle' },
    },
    update_reviewer_authority: {
      summary: DelegationUpdateReviewerAuthoritySummary,
      tags: { label: 'Update Reviewer', color: 'blue', variant: 'subtle' },
    },

    // Cluster state and the bot's epoch lock
    initialize_cluster_info: {
      summary: DelegationInitializeClusterInfoSummary,
      tags: { label: 'Initialize Cluster', color: 'purple', variant: 'subtle' },
    },
    update_cluster_info: {
      summary: DelegationUpdateClusterInfoSummary,
      tags: { label: 'Update Cluster', color: 'gray', variant: 'subtle' },
    },
    set_cluster_epoch: {
      summary: DelegationSetClusterEpochSummary,
      tags: { label: 'Set Cluster Epoch', color: 'amber', variant: 'subtle' },
    },
    acquire_epoch_lock: {
      summary: DelegationAcquireEpochLockSummary,
      tags: { label: 'Acquire Epoch Lock', color: 'gray', variant: 'subtle' },
    },
    release_epoch_lock: {
      summary: DelegationReleaseEpochLockSummary,
      tags: { label: 'Release Epoch Lock', color: 'green', variant: 'subtle' },
    },
    force_release_lock: {
      summary: DelegationForceReleaseLockSummary,
      tags: { label: 'Force Release Lock', color: 'amber', variant: 'subtle' },
    },
  },
});

// ============================================
// Memo Program
// ============================================
registry.register({
  programId: [
    'MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr', // Memo Program
    'Memo1UhkJRfHyvLMcVucJwxXeuD728EqVDDwQDxFMNo', // Legacy Memo Program
  ],
  name: 'Memo Program',
  instructions: {
    Memo: {
      summary: MemoSummary,
      tags: { label: 'Memo', color: 'blue', variant: 'subtle' },
    },
  },
});

// ============================================
// X1 SPL Stake Pool Program (Fork)
// ============================================
registry.register({
  programId: process.env.APP_STAKE_POOL_PROGRAM_ID || 'XPoo1Fx6KNgeAzFcq2dPTo95bWGUSj5KdPVqYj9CZux',
  name: 'X1 Stake Pool',
  idl: stakePoolIdl,
  instructions: {
    depositSol: {
      summary: StakePoolDepositSummary,
      tags: { label: 'Stake Deposit', color: 'green', variant: 'subtle' },
    },
    depositSolWithSlippage: {
      summary: StakePoolDepositSummary,
      tags: { label: 'Stake Deposit', color: 'green', variant: 'subtle' },
    },
    withdrawSol: {
      summary: StakePoolWithdrawSummary,
      tags: { label: 'Stake Withdraw', color: 'orange', variant: 'subtle' },
    },
  },
});

// ============================================
// Warp Bridge
// ============================================
// One program ID on every chain the bridge spans.
registry.register({
  programId: WARP_BRIDGE_PROGRAM_ID,
  name: 'Warp Bridge',
  idl: warpBridgeIdl,
  instructions: {
    // Transfers
    bridge_out: {
      summary: BridgeOutSummary,
      tags: { label: 'Bridge Out', color: 'orange', variant: 'subtle' },
    },
    bridge_in_v2: {
      summary: BridgeInV2Summary,
      tags: { label: 'Bridge In', color: 'green', variant: 'subtle' },
    },
    // Legacy v1 paths: retired in favour of staged v2 consensus (the on-chain
    // `v1_in_disabled` flag is set), so these are tagged but not summarized.
    bridge_in: {
      tags: { label: 'Bridge In (v1, legacy)', color: 'gray', variant: 'subtle' },
    },
    claim: {
      summary: BridgeClaimSummary,
      tags: { label: 'Claim', color: 'blue', variant: 'subtle' },
    },

    // Token management
    register_token: {
      summary: BridgeRegisterTokenSummary,
      tags: { label: 'Register Token', color: 'cyan', variant: 'subtle' },
    },
    deregister_token: {
      summary: BridgeDeregisterTokenSummary,
      tags: { label: 'Deregister Token', color: 'red', variant: 'subtle' },
    },
    update_token_registry: {
      summary: BridgeUpdateTokenRegistrySummary,
      tags: { label: 'Update Token', color: 'blue', variant: 'subtle' },
    },
    set_token_fees: {
      summary: BridgeSetTokenFeesSummary,
      tags: { label: 'Set Token Fees', color: 'gray', variant: 'subtle' },
    },
    set_whale_limits: {
      summary: BridgeSetWhaleLimitsSummary,
      tags: { label: 'Set Whale Limits', color: 'amber', variant: 'subtle' },
    },
    initialize_vault: {
      summary: BridgeInitializeVaultSummary,
      tags: { label: 'Initialize Vault', color: 'teal', variant: 'subtle' },
    },
    set_vault_balance: {
      summary: BridgeSetVaultBalanceSummary,
      tags: { label: 'Set Vault Balance', color: 'amber', variant: 'subtle' },
    },
    transfer_mint_authority: {
      summary: BridgeTransferMintAuthoritySummary,
      tags: { label: 'Transfer Mint Auth', color: 'red', variant: 'subtle' },
    },
    set_token_pause: {
      summary: BridgeSetTokenPauseSummary,
      tags: { label: 'Pause/Resume Token', color: 'red', variant: 'subtle' },
    },
    set_token_limits: {
      summary: BridgeSetTokenLimitsSummary,
      tags: { label: 'Set Token Limits', color: 'amber', variant: 'subtle' },
    },

    // Guardians and staged consensus
    set_guardians_v2: {
      summary: BridgeSetGuardiansV2Summary,
      tags: { label: 'Set Guardians', color: 'blue', variant: 'subtle' },
    },
    set_guardians: {
      tags: { label: 'Set Guardians (v1, legacy)', color: 'gray', variant: 'subtle' },
    },
    initialize_guardian_set_v2: {
      summary: BridgeInitializeGuardianSetV2Summary,
      tags: { label: 'Init Guardian Set', color: 'purple', variant: 'subtle' },
    },
    post_signatures: {
      summary: BridgePostSignaturesSummary,
      tags: { label: 'Post Signatures', color: 'blue', variant: 'subtle' },
    },
    close_signature_set: {
      summary: BridgeCloseSignatureSetSummary,
      tags: { label: 'Close Signature Set', color: 'gray', variant: 'subtle' },
    },
    set_v1_bridge_in_disabled: {
      summary: BridgeSetV1DisabledSummary,
      tags: { label: 'Toggle v1 Bridge In', color: 'amber', variant: 'subtle' },
    },

    // Global configuration
    initialize: {
      summary: BridgeInitializeSummary,
      tags: { label: 'Initialize', color: 'purple', variant: 'subtle' },
    },
    initialize_roles: {
      summary: BridgeInitializeRolesSummary,
      tags: { label: 'Initialize Roles', color: 'indigo', variant: 'subtle' },
    },
    pause: {
      summary: BridgePauseSummary,
      tags: { label: 'Pause Bridge', color: 'red', variant: 'subtle' },
    },
    unpause: {
      summary: BridgeUnpauseSummary,
      tags: { label: 'Unpause Bridge', color: 'green', variant: 'subtle' },
    },
    set_fees: {
      summary: BridgeSetFeesSummary,
      tags: { label: 'Set Fees', color: 'gray', variant: 'subtle' },
    },
    set_chain_id: {
      summary: BridgeSetChainIdSummary,
      tags: { label: 'Set Chain ID', color: 'red', variant: 'subtle' },
    },
    set_role: {
      summary: BridgeSetRoleSummary,
      tags: { label: 'Set Role', color: 'indigo', variant: 'subtle' },
    },
    transfer_admin: {
      summary: BridgeTransferAdminSummary,
      tags: { label: 'Transfer Admin', color: 'red', variant: 'subtle' },
    },

    // Manual review and delayed release
    set_manual_review: {
      summary: BridgeSetManualReviewSummary,
      tags: { label: 'Manual Review', color: 'amber', variant: 'subtle' },
    },
    set_delayed_release_maturity: {
      summary: BridgeSetDelayedReleaseMaturitySummary,
      tags: { label: 'Set Release Time', color: 'amber', variant: 'subtle' },
    },
    release_delayed_inbound: {
      summary: BridgeReleaseDelayedInboundSummary,
      tags: { label: 'Release Held Transfer', color: 'green', variant: 'subtle' },
    },
    settle_delayed: {
      summary: BridgeSettleDelayedSummary,
      tags: { label: 'Settle Held Transfer', color: 'blue', variant: 'subtle' },
    },

    // Incident recovery (root only, irreversible)
    initialize_recovery_policy: {
      summary: BridgeInitializeRecoveryPolicySummary,
      tags: { label: 'Init Recovery Policy', color: 'indigo', variant: 'subtle' },
    },
    set_recovery_mode: {
      summary: BridgeSetRecoveryModeSummary,
      tags: { label: 'Set Recovery Mode', color: 'red', variant: 'subtle' },
    },
    cancel_inbound: {
      summary: BridgeCancelInboundSummary,
      tags: { label: 'Cancel Inbound', color: 'red', variant: 'subtle' },
    },
    post_cancellation_signatures: {
      summary: BridgePostCancellationSignaturesSummary,
      tags: { label: 'Post Cancellation Sigs', color: 'indigo', variant: 'subtle' },
    },
    reverse_outgoing: {
      summary: BridgeReverseOutgoingSummary,
      tags: { label: 'Reverse Outgoing', color: 'red', variant: 'subtle' },
    },

    // Account migrations
    migrate_config: {
      summary: BridgeMigrateConfigSummary,
      tags: { label: 'Migrate Config', color: 'yellow', variant: 'subtle' },
    },
    migrate_token_registry: {
      summary: BridgeMigrateTokenRegistrySummary,
      tags: { label: 'Migrate Token', color: 'yellow', variant: 'subtle' },
    },
  },
});

// ============================================
// Vesting
// ============================================
// Each deployment is a separate program instance with its own immutable
// principal schedule (mainnet monthly, testnet monthly and testnet linear), so
// every known ID is registered.
registry.register({
  programId: VESTING_PROGRAM_ID_LIST,
  name: 'Vesting',
  idl: vestingIdl,
  instructions: {
    // Treasury administration
    initialize_treasury: {
      summary: VestingInitializeTreasurySummary,
      tags: { label: 'Initialize Treasury', color: 'purple', variant: 'subtle' },
    },
    pause: {
      summary: VestingPauseSummary,
      tags: { label: 'Pause / Unpause', color: 'yellow', variant: 'subtle' },
    },
    transfer_admin: {
      summary: VestingTransferAdminSummary,
      tags: { label: 'Transfer Admin', color: 'red', variant: 'subtle' },
    },
    activate_claims: {
      summary: VestingActivateClaimsSummary,
      tags: { label: 'Activate Claims', color: 'green', variant: 'subtle' },
    },

    // Grants
    create_grant: {
      summary: VestingCreateGrantSummary,
      tags: { label: 'Create Grant', color: 'blue', variant: 'subtle' },
    },
    cancel_grant: {
      summary: VestingCancelGrantSummary,
      tags: { label: 'Cancel Grant', color: 'red', variant: 'subtle' },
    },
    replace_beneficiary: {
      summary: VestingReplaceBeneficiarySummary,
      tags: { label: 'Replace Beneficiary', color: 'orange', variant: 'subtle' },
    },

    // Beneficiary claims
    claim_principal: {
      summary: VestingClaimSummary,
      tags: { label: 'Claim Principal', color: 'cyan', variant: 'subtle' },
    },
    claim_yield: {
      summary: VestingClaimSummary,
      tags: { label: 'Claim Yield', color: 'cyan', variant: 'subtle' },
    },
  },
});

// ============================================
// Burn Ledger (x1-labs/xnt-burn)
// ============================================
// Burns XNT to the incinerator and records each burn. Same ID on mainnet and testnet.
registry.register({
  programId: BURN_LEDGER_PROGRAM_ID,
  name: 'Burn Ledger',
  idl: burnLedgerIdl,
  instructions: {
    burn: {
      summary: BurnLedgerBurnSummary,
      tags: { label: 'Burn', color: 'red', variant: 'subtle' },
    },
  },
});

// ============================================
// Add your custom programs here
// ============================================
// Example:
// registry.register({
//   programId: 'YourProgramId123...',
//   name: 'Your Program Name',
//   idl: yourIdl,  // Optional
//   instructions: {
//     YourInstruction: {
//       summary: YourInstructionSummary,  // Optional React component
//       tags: { label: 'Your Action', color: 'blue', variant: 'subtle' }
//     }
//   }
// });

// Export registry for direct access if needed
export { registry } from './lib/registry';
