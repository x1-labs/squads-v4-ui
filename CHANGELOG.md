## [1.0.16](https://github.com/Squads-Protocol/public-v4-client/compare/v1.0.15...v1.0.16) (2025-03-06)


### Bug Fixes

* **lockfile:** updated lockfile ([c8e1b4a](https://github.com/Squads-Protocol/public-v4-client/commit/c8e1b4a3d209b7c1c3cfc4d9e7edb8e187e22833))

## [1.3.0](https://github.com/x1-labs/squads-v4-ui/compare/v1.2.3...v1.3.0) (2026-12-29)


### Features

* add batch transaction system for multisig proposals ([#8](https://github.com/x1-labs/squads-v4-ui/issues/8)) ([50e0e2a](https://github.com/x1-labs/squads-v4-ui/commit/50e0e2a5a93276d7dfdaa7ec7df479facc7ff723))
* add comprehensive validator management system ([6186cbb](https://github.com/x1-labs/squads-v4-ui/commit/6186cbbb6493a19264009b3983b261be625a6c88))
* add extend program option to program manager ([95f3f3e](https://github.com/x1-labs/squads-v4-ui/commit/95f3f3e87e9a9a3c427cabb5bd3cd1256cd2367c))
* add memo support for asset transfers ([65b5d0f](https://github.com/x1-labs/squads-v4-ui/commit/65b5d0fb010d8b416387478c56d2f8b27c515063))
* add multisig address to URL structure ([46c003e](https://github.com/x1-labs/squads-v4-ui/commit/46c003e189a3deebd378aa0e65aa3a1d598b0e8c))
* add validator metadata display to validators page ([86bad7a](https://github.com/x1-labs/squads-v4-ui/commit/86bad7afebbb063093a095022156b801596f2e51))
* add vault address display under vault selector in left menu ([7ceb2d7](https://github.com/x1-labs/squads-v4-ui/commit/7ceb2d77b0775206613cffbfdce09d5f523ff83b))
* add XNT staking support with SPL stake pools ([1ee0304](https://github.com/x1-labs/squads-v4-ui/commit/1ee0304c3493ab1d379c6c61cac7c1c3ab6c0b68))
* auto-add env squads when wallet connects if user is member ([38dfa63](https://github.com/x1-labs/squads-v4-ui/commit/38dfa6393f1cf212068e57d97d0f25c926b88e78))
* batch cancel stale Approved proposals; fix Cancel/Reject gating ([#33](https://github.com/x1-labs/squads-v4-ui/issues/33)) ([eb17ad9](https://github.com/x1-labs/squads-v4-ui/commit/eb17ad93968f2a023e3e171554c2a2a8282fca36))
* centralize vault selector in squad switcher ([b9f7017](https://github.com/x1-labs/squads-v4-ui/commit/b9f7017424ce0413a1c32afa77056e3d383905de))
* configure the multisig time lock and wait for it before execute (XLT-422) ([#34](https://github.com/x1-labs/squads-v4-ui/issues/34)) ([06dc241](https://github.com/x1-labs/squads-v4-ui/commit/06dc24133e19bf78ed03f8c84b7d20fe507f2a43))
* **confimation:** insure that signature is processed ([83c5f9f](https://github.com/x1-labs/squads-v4-ui/commit/83c5f9f2c7ba71fe64904043d2dff5038795f227))
* decode and summarize burn-ledger instructions ([#47](https://github.com/x1-labs/squads-v4-ui/issues/47)) ([bf51de1](https://github.com/x1-labs/squads-v4-ui/commit/bf51de19c8d0c333a64454abae7c4c2694bb3834))
* decode and summarize delegation program instructions ([#19](https://github.com/x1-labs/squads-v4-ui/issues/19)) ([7ef1d5e](https://github.com/x1-labs/squads-v4-ui/commit/7ef1d5e4fb3e388fda0f006426853b22eb026b4f))
* decode and summarize vesting program instructions ([#31](https://github.com/x1-labs/squads-v4-ui/issues/31)) ([68858a4](https://github.com/x1-labs/squads-v4-ui/commit/68858a4ab0d35799280e9a3aadc9e7bea6d2cc1f))
* decode and summarize warp bridge instructions ([#20](https://github.com/x1-labs/squads-v4-ui/issues/20)) ([bd9959e](https://github.com/x1-labs/squads-v4-ui/commit/bd9959efebc094057d0529d7c329ad58f7bfc2fb))
* decode post-PR-121 warp bridge instructions ([2892921](https://github.com/x1-labs/squads-v4-ui/commit/2892921badecefc7ccf7ca35fcced31c8307c93d))
* decode the delegation repeat-removal penalty ([#21](https://github.com/x1-labs/squads-v4-ui/issues/21)) ([e5b17d9](https://github.com/x1-labs/squads-v4-ui/commit/e5b17d939428b923faca719ef7c1c47fb39ff779))
* **first:** initial setup ([22d6179](https://github.com/x1-labs/squads-v4-ui/commit/22d61794e69076609667a368b7941a2da9ffa6a0))
* improve balance formatting in asset panel ([7c04256](https://github.com/x1-labs/squads-v4-ui/commit/7c042565cc506087e78249f11235452109633c71))
* list, add, remove and use spending limits (XLT-439) ([#37](https://github.com/x1-labs/squads-v4-ui/issues/37)) ([40a9acb](https://github.com/x1-labs/squads-v4-ui/commit/40a9acba3604495d45b257ae0d096eac1e62a70a))
* **manifest:** added build manifest.json ([f2bf41f](https://github.com/x1-labs/squads-v4-ui/commit/f2bf41fd13d7db0c161df5c9ec582e2dd3421c0b))
* move staking panels to dedicated /stake page ([264964e](https://github.com/x1-labs/squads-v4-ui/commit/264964e73694e1fdff42675e63cee8b90a10033a))
* **ms-config-lookup:** set to 300 for sig limit ([7295b1f](https://github.com/x1-labs/squads-v4-ui/commit/7295b1fcc3cb77c3046f96d92ad72ddbe83cf974))
* **ms-config-lookup:** set to 300 for sig limit ([f0d2580](https://github.com/x1-labs/squads-v4-ui/commit/f0d2580a24f33d849a0087b3bdafb331ce6da158))
* offer to sign again when the wallet returns an expired signature ([#46](https://github.com/x1-labs/squads-v4-ui/issues/46)) ([603eb52](https://github.com/x1-labs/squads-v4-ui/commit/603eb52d46ec0b3622de8a76b90cdbe90f3dc256))
* resolve the native token symbol per network ([#23](https://github.com/x1-labs/squads-v4-ui/issues/23)) ([6999421](https://github.com/x1-labs/squads-v4-ui/commit/6999421ff088b36ba796265f2fad3fd76e1a9c08))
* **scan-for-ms:** scan through vault sigs to find ms ([b2b64ee](https://github.com/x1-labs/squads-v4-ui/commit/b2b64eec3ae50a6b49d4b79be06380feccd76920))
* **scan-for-ms:** scan through vault sigs to find ms ([7375783](https://github.com/x1-labs/squads-v4-ui/commit/7375783a0e0fc46f95a59c4366b7b14e59e37f2f))
* simplify transaction URLs by auto-detecting squad from transaction ([a832d4b](https://github.com/x1-labs/squads-v4-ui/commit/a832d4b0b638c184d1da508a0934ff3f50527b05))
* summarize token mint instructions ([#48](https://github.com/x1-labs/squads-v4-ui/issues/48)) ([7d9b870](https://github.com/x1-labs/squads-v4-ui/commit/7d9b870c90bf670ed57d7a712e2a3a9559834efa))
* support per-network env files and namespace settings by network ([#13](https://github.com/x1-labs/squads-v4-ui/issues/13)) ([5ff09f4](https://github.com/x1-labs/squads-v4-ui/commit/5ff09f49ff8fb4b45e79d235ea39b7e9d30c3df5))
* **tx-import:** added vault selector ([881420e](https://github.com/x1-labs/squads-v4-ui/commit/881420e2e2f1e2a0c411ddfdbe7aa369bcde6b71))
* validator staking ([#3](https://github.com/x1-labs/squads-v4-ui/issues/3)) ([ff1625a](https://github.com/x1-labs/squads-v4-ui/commit/ff1625a19d98b8629e592034c28a316772c58e9e))
* **web:** Add Program Manager Page ([9df4dab](https://github.com/x1-labs/squads-v4-ui/commit/9df4dabb5128a8cf46e480f8e77e3bd26c7f69b7))


### Bug Fixes

* accept a blockhash the wallet refreshes after a slow approval ([#45](https://github.com/x1-labs/squads-v4-ui/issues/45)) ([35fc47b](https://github.com/x1-labs/squads-v4-ui/commit/35fc47b41cae9e5d3672f3e8b45a29605e4d4981))
* **access:** useAccess hook added for member check ([a738957](https://github.com/x1-labs/squads-v4-ui/commit/a738957f6cca520f4cf20a3847bcc3a0beb1c4df))
* add Vercel rewrites for client-side routing ([6b1a820](https://github.com/x1-labs/squads-v4-ui/commit/6b1a82016aa0c2b4fb4a46ea76d5e3eda4286d16))
* add wallet adapters to support Backpack and other wallets ([fdcbfc6](https://github.com/x1-labs/squads-v4-ui/commit/fdcbfc680a35bef51a47c66e21db8e55cb29695b))
* **add-member:** added check to see if already exists ([54266eb](https://github.com/x1-labs/squads-v4-ui/commit/54266ebb3f31fad0f8df562019e9919671abf017))
* address review of warp bridge preflight ([615251c](https://github.com/x1-labs/squads-v4-ui/commit/615251c4fd9b8669a1018a6646d06bc40ab69466))
* allow adding multiple squads without navigation ([5627e9b](https://github.com/x1-labs/squads-v4-ui/commit/5627e9b3ea9f7eb16a95cc4e594bb714a6d63f1c))
* ask before proposing when the test simulation could not run ([#52](https://github.com/x1-labs/squads-v4-ui/issues/52)) ([dbdbb83](https://github.com/x1-labs/squads-v4-ui/commit/dbdbb834a7550f1ea3e6bb23fd475947d7e5bc6a))
* **babel:** dependabot alert ([e5c7392](https://github.com/x1-labs/squads-v4-ui/commit/e5c7392313bd2baacc1990284238fa2cfa8846ec))
* cap stake pool unstake at what the reserve can pay out ([#30](https://github.com/x1-labs/squads-v4-ui/issues/30)) ([605fcd2](https://github.com/x1-labs/squads-v4-ui/commit/605fcd2f361564f4dd49ff47d4df9277ac1b372c))
* **cleanup:** unused directives and semver ([ee1258f](https://github.com/x1-labs/squads-v4-ui/commit/ee1258ffa741a0946475c5f2cc725869e94cead4))
* close inactive stake accounts on withdraw instead of stranding rent ([#17](https://github.com/x1-labs/squads-v4-ui/issues/17)) ([feda2ce](https://github.com/x1-labs/squads-v4-ui/commit/feda2ce34d22f097f047aa9be068a16d5b7a17d9))
* combine batch executes into single transaction like approvals ([d1cfead](https://github.com/x1-labs/squads-v4-ui/commit/d1cfead0c7592bfeb15b594e8004383632f7b204))
* **confirm:** added wait for confirmation logic in utils ([38380ff](https://github.com/x1-labs/squads-v4-ui/commit/38380ff8472faa72bc6853141db3f2148343561d))
* **confirmation:** better confirmation logic ([6a46192](https://github.com/x1-labs/squads-v4-ui/commit/6a4619246bb3d6c78e8a3798416387748d438659))
* **confirmations:** better handling in tx import ([884229b](https://github.com/x1-labs/squads-v4-ui/commit/884229bf4018bd1a51e935676bc7e27eedeb9d6d))
* **confirmations:** fixed false positives ([0aa98bc](https://github.com/x1-labs/squads-v4-ui/commit/0aa98bc49e4d4d144dc955c7d0c501d21caafb8a))
* **confirmations:** reject on missing confirmations ([c41bda5](https://github.com/x1-labs/squads-v4-ui/commit/c41bda54a266561a05821b1826ad0ed02a157336))
* count earlier top-ups and grants in vesting vault coverage checks ([#42](https://github.com/x1-labs/squads-v4-ui/issues/42)) ([98dc154](https://github.com/x1-labs/squads-v4-ui/commit/98dc1541a2c1d989e4d902ed18b3c18778650ffd))
* decode SetTimeLock and AddSpendingLimit config actions (XLT-440) ([#36](https://github.com/x1-labs/squads-v4-ui/issues/36)) ([8ac945b](https://github.com/x1-labs/squads-v4-ui/commit/8ac945b3509f66a9ac96adcde8476d852bc7a05b))
* decode vesting instructions on the deployed mainnet program ([#32](https://github.com/x1-labs/squads-v4-ui/issues/32)) ([de0f184](https://github.com/x1-labs/squads-v4-ui/commit/de0f184f5633e30b3ab5956c6846fee4221a43cd))
* eliminate console errors ([45c2c4d](https://github.com/x1-labs/squads-v4-ui/commit/45c2c4d2142e4245bb1f6b69755767885d8c6b80))
* **error-boundary:** add at page level to capture and preserve nav ([7a35c63](https://github.com/x1-labs/squads-v4-ui/commit/7a35c63e4e9a63a29420f90455218a95d1f086f0))
* **error-boundary:** include message regarding rpc ([25084e7](https://github.com/x1-labs/squads-v4-ui/commit/25084e7aa4e63573fde0bc2df3b3ef403b862501))
* explain wallet account switch on sign (XLT-444) ([#39](https://github.com/x1-labs/squads-v4-ui/issues/39)) ([9f77398](https://github.com/x1-labs/squads-v4-ui/commit/9f77398cbfc967cb1f91be5922c9fc3fa964860e))
* **explorer:** custom explorer link support ([956fd85](https://github.com/x1-labs/squads-v4-ui/commit/956fd85033679cebaeac95abdac9b7cc01fe6c0d))
* **favicon:** added squads favicon.ico ([cec7b27](https://github.com/x1-labs/squads-v4-ui/commit/cec7b273545d9fb61f24331b271610be53794632))
* format total staked value with thousands separators ([68e7855](https://github.com/x1-labs/squads-v4-ui/commit/68e78553d3d8e5334c2ce63c1918e882e331cfa8))
* handle SDK's 12-byte format in Vote Program withdraw decoder ([8f5b068](https://github.com/x1-labs/squads-v4-ui/commit/8f5b0680fd81b4ebdfb446eb77d2495f32ac1922))
* **hash-router:** added hashrouter for routes ([bfa3f4a](https://github.com/x1-labs/squads-v4-ui/commit/bfa3f4a3499c320716a4e37e14c2fcd0c65d3b81))
* **import-tx:** check wallet status ([2a440cd](https://github.com/x1-labs/squads-v4-ui/commit/2a440cd84c32cc4129394f75e9865124057ea6da))
* improve Backpack wallet detection and initialization timing ([ab4d68d](https://github.com/x1-labs/squads-v4-ui/commit/ab4d68d18f73d05e519dfbfc0b42f8e02a0a1f8e))
* improve mobile responsiveness for validators page ([554001f](https://github.com/x1-labs/squads-v4-ui/commit/554001f5cda4a8182631a3e86a489f900ba7d53d))
* improve token metadata lookup for SPL Token and Token 2022 ([#5](https://github.com/x1-labs/squads-v4-ui/issues/5)) ([76ecfc2](https://github.com/x1-labs/squads-v4-ui/commit/76ecfc25ab473880633f15151186f1bbd990140b))
* **inputs:** added trim to the input fields ([2ef9986](https://github.com/x1-labs/squads-v4-ui/commit/2ef998612615fde26bc739be8b46a9926cabe1d1))
* keep current page when switching squads ([1e1e267](https://github.com/x1-labs/squads-v4-ui/commit/1e1e267a1158fc0f8cccc484ac079825c250f5e1))
* keep the decimals of active and inactive stake ([#50](https://github.com/x1-labs/squads-v4-ui/issues/50)) ([c5f49a4](https://github.com/x1-labs/squads-v4-ui/commit/c5f49a41472278ca3cc17afa3b0a2e70d8cb0bf8))
* keep the execute dialog open when its inputs are clicked ([#26](https://github.com/x1-labs/squads-v4-ui/issues/26)) ([2ab359f](https://github.com/x1-labs/squads-v4-ui/commit/2ab359f8f90ec955742ab20235991ba9122f65d0))
* label cancelled amount as net and drop a repeated mode hint ([0f7283d](https://github.com/x1-labs/squads-v4-ui/commit/0f7283d76a76090c2a2326c54d5fe63fa0830150))
* **lockfile:** updated lockfile ([c8e1b4a](https://github.com/x1-labs/squads-v4-ui/commit/c8e1b4a3d209b7c1c3cfc4d9e7edb8e187e22833))
* **main:** Permit T22 tokens && Fix rent payer issue in wrapped message ([#26](https://github.com/x1-labs/squads-v4-ui/issues/26)) ([0b7ffb3](https://github.com/x1-labs/squads-v4-ui/commit/0b7ffb3ea313b8641a3bf415db2cfad7759af753))
* make "Sign again" reachable with the keyboard ([#54](https://github.com/x1-labs/squads-v4-ui/issues/54)) ([0b7cccb](https://github.com/x1-labs/squads-v4-ui/commit/0b7cccb767cf39202d78c9938e2f09b216e1cb6c))
* mirror warp bridge handler guards in instruction summaries ([ce4c05a](https://github.com/x1-labs/squads-v4-ui/commit/ce4c05a92ca338cfa0d02797ca5748dbe39334aa))
* **modal:** dismiss modal after success ([5c90919](https://github.com/x1-labs/squads-v4-ui/commit/5c909195463419e01b581d3cd62016d28def31db))
* **modals:** better modal handling ([8a344a7](https://github.com/x1-labs/squads-v4-ui/commit/8a344a704e6dac0f44826bc42b7d82aedbcc6c0e))
* **ms-search:** error handling and toast ([0132422](https://github.com/x1-labs/squads-v4-ui/commit/01324227c0d2438488e5467fc2a85a7e65c2c576))
* **ms-search:** error handling and toast ([300655d](https://github.com/x1-labs/squads-v4-ui/commit/300655dda6a90e38f2120888102d2c0889fbabfb))
* **nav-error:** updated rpc error flow and nav ([c31a697](https://github.com/x1-labs/squads-v4-ui/commit/c31a6970a60a8db6410246dde7c61c85542b8378))
* offer to sign again in the batch panels ([#51](https://github.com/x1-labs/squads-v4-ui/issues/51)) ([35a5dc0](https://github.com/x1-labs/squads-v4-ui/commit/35a5dc0d5d2a1c4c698d67526a3484a670829c82))
* **pagination:** fixed tx pagination on search/hash ([1d3ceef](https://github.com/x1-labs/squads-v4-ui/commit/1d3ceef995fd3bd24bacd20c4e5c29677ad955c8))
* **permissions:** human readable from bitmask ([b5deca6](https://github.com/x1-labs/squads-v4-ui/commit/b5deca69dec3313f988207fc07d1e3d3f09525af))
* properly filter validators by selected vault ([5f326c4](https://github.com/x1-labs/squads-v4-ui/commit/5f326c438a1ac130ebad5fb1a3c7be9b35d20673))
* re-check network identity, plus two send-path cleanups ([#28](https://github.com/x1-labs/squads-v4-ui/issues/28)) ([dbb0cc4](https://github.com/x1-labs/squads-v4-ui/commit/dbb0cc496b507d2562d1392c79d309a6fb405495))
* rebroadcast transactions until the blockhash expires ([#24](https://github.com/x1-labs/squads-v4-ui/issues/24)) ([f5ab7ed](https://github.com/x1-labs/squads-v4-ui/commit/f5ab7ed9b514a5e435f8c39fa70c81828e239989))
* remove duplicate bottom mobile navigation menu ([3dc391c](https://github.com/x1-labs/squads-v4-ui/commit/3dc391c6317b7f080674c63e9c46ce470d16a758))
* remove signer flag from withdrawer account in Vote Program withdraw instruction for multisig execution ([9eedf0c](https://github.com/x1-labs/squads-v4-ui/commit/9eedf0c0d0f7de1526af1377e70349bf55156849))
* **remove-member:** added access hook on remove member ([3b996a5](https://github.com/x1-labs/squads-v4-ui/commit/3b996a5396565168b51bc45dd837165a5ffaece2))
* require Initiate/Vote and refresh the multisig after proposing (XLT-441) ([#38](https://github.com/x1-labs/squads-v4-ui/issues/38)) ([8ba9aea](https://github.com/x1-labs/squads-v4-ui/commit/8ba9aea0c5806c9080c944d1dade18571ab08a33))
* require upgrade authority signature for program extend ([5f8e76d](https://github.com/x1-labs/squads-v4-ui/commit/5f8e76d81c003624d238b75cbb0870ef1515006d))
* resolve blank page and infinite loop issues ([9462112](https://github.com/x1-labs/squads-v4-ui/commit/946211258394a631cdf4bd78dc95f254be3f77c7))
* resolve React hooks order issue in MembershipWarning ([0a4e553](https://github.com/x1-labs/squads-v4-ui/commit/0a4e5536f5bae9cddbe897d201fc38c69860043b))
* restore tag extraction in transaction table ([64edd48](https://github.com/x1-labs/squads-v4-ui/commit/64edd481489c0fd9628cabe54c1a3e434c5d4d3c))
* round the removal count up, matching strike_tier on-chain ([#22](https://github.com/x1-labs/squads-v4-ui/issues/22)) ([242ad1e](https://github.com/x1-labs/squads-v4-ui/commit/242ad1e37a78d72af6d4814d80ec40035b6ae58b))
* select a new squad after creating it ([#49](https://github.com/x1-labs/squads-v4-ui/issues/49)) ([d73d056](https://github.com/x1-labs/squads-v4-ui/commit/d73d056f6db19074947ec8bff645cb21d4df04b4))
* send extend program directly from wallet instead of via multisig ([c9466be](https://github.com/x1-labs/squads-v4-ui/commit/c9466be64900e6c59c05c30c3c00d1304bff7f00))
* show welcome screen on root path and fix navigation highlighting ([0ada1f2](https://github.com/x1-labs/squads-v4-ui/commit/0ada1f2af5e89eb948eb45388205f974242db4cb))
* silently reconnect wallet on tab focus after lock ([#18](https://github.com/x1-labs/squads-v4-ui/issues/18)) ([cbd671b](https://github.com/x1-labs/squads-v4-ui/commit/cbd671b2f4c1c2e8bba595b2e6621a56d6dc862e))
* stabilize wallet connection and use sign-only tx flow ([#12](https://github.com/x1-labs/squads-v4-ui/issues/12)) ([5ec0504](https://github.com/x1-labs/squads-v4-ui/commit/5ec05040c58afb9ba3a651cbf5a4ca12fbacd0f3))
* stop a Solana RPC URL resolving to X1 Mainnet ([#29](https://github.com/x1-labs/squads-v4-ui/issues/29)) ([60c2a1f](https://github.com/x1-labs/squads-v4-ui/commit/60c2a1fc44c639c4b45dfbb8a205db206516b5bb))
* **switch-squad:** added text to switch squads ([95b9c18](https://github.com/x1-labs/squads-v4-ui/commit/95b9c18cbc9b37f6947178cc320b66805ec71359))
* **table:** removed &lt;div&gt; to resolve react warning ([60d4923](https://github.com/x1-labs/squads-v4-ui/commit/60d4923ce4d6ee372873f3c6e6f9257640bca37a))
* **threshold-input:** adjusted form display ([9bd7bf1](https://github.com/x1-labs/squads-v4-ui/commit/9bd7bf1bed3ee95759973a4868544b2d64d65d1d))
* **threshold:** threshold form cleanup ([3041073](https://github.com/x1-labs/squads-v4-ui/commit/3041073f2087b75b52beb6dab365e9b8083db1c6))
* **threshold:** updated threshold form and component props ([4ba207a](https://github.com/x1-labs/squads-v4-ui/commit/4ba207a325964effad05efa1facaa22dc34658e9))
* **transactions:** if page less than 1, set to 1 ([335551f](https://github.com/x1-labs/squads-v4-ui/commit/335551f868e7b5770e0a24763442feed033ea2d9))
* **transactions:** set page list to 10 ([f3ccd6d](https://github.com/x1-labs/squads-v4-ui/commit/f3ccd6d9313468c6334312ad289537338aa210c6))
* **transactions:** show (stale) for deprecated txs ([a4ba9eb](https://github.com/x1-labs/squads-v4-ui/commit/a4ba9ebfb902a3fc00b0ac7802351065f559cd67))
* **transactions:** stale label in status ([52b5de3](https://github.com/x1-labs/squads-v4-ui/commit/52b5de39c06b507e20115df23501703fc8334777))
* treat deactivated genesis stakes as inactive and guard batch unstake ([#15](https://github.com/x1-labs/squads-v4-ui/issues/15)) ([d80946f](https://github.com/x1-labs/squads-v4-ui/commit/d80946f116761c9c02980ef8e791a3602874aef4))
* update transaction URLs to include multisig address ([04c09a7](https://github.com/x1-labs/squads-v4-ui/commit/04c09a7aa3f52780b66a4bc6443c766bcf38eb1c))
* update unstake dialog title and add max button ([a0c00d5](https://github.com/x1-labs/squads-v4-ui/commit/a0c00d56c9a2345e58272f1b5cf50285474f5faa))
* use configured network RPC for wallet adapter connection ([#9](https://github.com/x1-labs/squads-v4-ui/issues/9)) ([5f886a5](https://github.com/x1-labs/squads-v4-ui/commit/5f886a577ac52a731669db3147bdfe609ae056b1))
* use selected vault index in staking panels ([c3dbcf2](https://github.com/x1-labs/squads-v4-ui/commit/c3dbcf2ffc0475b17d3cc4cb07f42d660b185698))
* validate buffer authority matches vault before program upgrade proposal ([0636244](https://github.com/x1-labs/squads-v4-ui/commit/0636244645f8f8452dd7affa7e2f086339eea181))
* **vault-select:** added all 256 vaults ([09e8ebf](https://github.com/x1-labs/squads-v4-ui/commit/09e8ebfdae739549edf9a85a323ab47669f90cd8))
* **wallet-connect:** error handling for wallet not connected ([8e931b3](https://github.com/x1-labs/squads-v4-ui/commit/8e931b33d8e39628d8e633037aadb0140286279e))
* withdraw stakes minus rent reserve to avoid close during cooldown ([#16](https://github.com/x1-labs/squads-v4-ui/issues/16)) ([8b22940](https://github.com/x1-labs/squads-v4-ui/commit/8b229403cdbf12acc982c5a7dd095d2522e130bf))


### Reverts

* remove unreliable squad discovery feature ([0576e84](https://github.com/x1-labs/squads-v4-ui/commit/0576e84b284aaac2a0065c417d6deb352eed7f46))

## [1.2.3](https://github.com/Squads-Protocol/public-v4-client/compare/v1.2.2...v1.2.3) (2025-03-13)


### Bug Fixes

* **babel:** dependabot alert ([e5c7392](https://github.com/Squads-Protocol/public-v4-client/commit/e5c7392313bd2baacc1990284238fa2cfa8846ec))
* **threshold-input:** adjusted form display ([9bd7bf1](https://github.com/Squads-Protocol/public-v4-client/commit/9bd7bf1bed3ee95759973a4868544b2d64d65d1d))
* **threshold:** updated threshold form and component props ([4ba207a](https://github.com/Squads-Protocol/public-v4-client/commit/4ba207a325964effad05efa1facaa22dc34658e9))

## [1.2.2](https://github.com/Squads-Protocol/public-v4-client/compare/v1.2.1...v1.2.2) (2025-03-12)


### Bug Fixes

* **confirmation:** better confirmation logic ([6a46192](https://github.com/Squads-Protocol/public-v4-client/commit/6a4619246bb3d6c78e8a3798416387748d438659))
* **confirmations:** better handling in tx import ([884229b](https://github.com/Squads-Protocol/public-v4-client/commit/884229bf4018bd1a51e935676bc7e27eedeb9d6d))
* **confirmations:** fixed false positives ([0aa98bc](https://github.com/Squads-Protocol/public-v4-client/commit/0aa98bc49e4d4d144dc955c7d0c501d21caafb8a))
* **confirmations:** reject on missing confirmations ([c41bda5](https://github.com/Squads-Protocol/public-v4-client/commit/c41bda54a266561a05821b1826ad0ed02a157336))
* **modal:** dismiss modal after success ([5c90919](https://github.com/Squads-Protocol/public-v4-client/commit/5c909195463419e01b581d3cd62016d28def31db))

## [1.2.1](https://github.com/Squads-Protocol/public-v4-client/compare/v1.2.0...v1.2.1) (2025-03-11)


### Bug Fixes

* **nav-error:** updated rpc error flow and nav ([c31a697](https://github.com/Squads-Protocol/public-v4-client/commit/c31a6970a60a8db6410246dde7c61c85542b8378))

## [1.2.0](https://github.com/Squads-Protocol/public-v4-client/compare/v1.1.0...v1.2.0) (2025-03-11)


### Features

* **tx-import:** added vault selector ([881420e](https://github.com/Squads-Protocol/public-v4-client/commit/881420e2e2f1e2a0c411ddfdbe7aa369bcde6b71))

## [1.1.0](https://github.com/Squads-Protocol/public-v4-client/compare/v1.0.16...v1.1.0) (2025-03-10)


### Features

* **confimation:** insure that signature is processed ([83c5f9f](https://github.com/Squads-Protocol/public-v4-client/commit/83c5f9f2c7ba71fe64904043d2dff5038795f227))
* **ms-config-lookup:** set to 300 for sig limit ([7295b1f](https://github.com/Squads-Protocol/public-v4-client/commit/7295b1fcc3cb77c3046f96d92ad72ddbe83cf974))
* **ms-config-lookup:** set to 300 for sig limit ([f0d2580](https://github.com/Squads-Protocol/public-v4-client/commit/f0d2580a24f33d849a0087b3bdafb331ce6da158))
* **scan-for-ms:** scan through vault sigs to find ms ([b2b64ee](https://github.com/Squads-Protocol/public-v4-client/commit/b2b64eec3ae50a6b49d4b79be06380feccd76920))
* **scan-for-ms:** scan through vault sigs to find ms ([7375783](https://github.com/Squads-Protocol/public-v4-client/commit/7375783a0e0fc46f95a59c4366b7b14e59e37f2f))
* **web:** Add Program Manager Page ([9df4dab](https://github.com/Squads-Protocol/public-v4-client/commit/9df4dabb5128a8cf46e480f8e77e3bd26c7f69b7))


### Bug Fixes

* **confirm:** added wait for confirmation logic in utils ([38380ff](https://github.com/Squads-Protocol/public-v4-client/commit/38380ff8472faa72bc6853141db3f2148343561d))
* **error-boundary:** add at page level to capture and preserve nav ([7a35c63](https://github.com/Squads-Protocol/public-v4-client/commit/7a35c63e4e9a63a29420f90455218a95d1f086f0))
* **error-boundary:** include message regarding rpc ([25084e7](https://github.com/Squads-Protocol/public-v4-client/commit/25084e7aa4e63573fde0bc2df3b3ef403b862501))
* **import-tx:** check wallet status ([2a440cd](https://github.com/Squads-Protocol/public-v4-client/commit/2a440cd84c32cc4129394f75e9865124057ea6da))
* **inputs:** added trim to the input fields ([2ef9986](https://github.com/Squads-Protocol/public-v4-client/commit/2ef998612615fde26bc739be8b46a9926cabe1d1))
* **modals:** better modal handling ([8a344a7](https://github.com/Squads-Protocol/public-v4-client/commit/8a344a704e6dac0f44826bc42b7d82aedbcc6c0e))
* **ms-search:** error handling and toast ([0132422](https://github.com/Squads-Protocol/public-v4-client/commit/01324227c0d2438488e5467fc2a85a7e65c2c576))
* **ms-search:** error handling and toast ([300655d](https://github.com/Squads-Protocol/public-v4-client/commit/300655dda6a90e38f2120888102d2c0889fbabfb))

## [1.0.15](https://github.com/Squads-Protocol/public-v4-client/compare/v1.0.14...v1.0.15) (2025-03-06)


### Bug Fixes

* **favicon:** added squads favicon.ico ([cec7b27](https://github.com/Squads-Protocol/public-v4-client/commit/cec7b273545d9fb61f24331b271610be53794632))
* **table:** removed <div> to resolve react warning ([60d4923](https://github.com/Squads-Protocol/public-v4-client/commit/60d4923ce4d6ee372873f3c6e6f9257640bca37a))

## [1.0.14](https://github.com/Squads-Protocol/public-v4-client/compare/v1.0.13...v1.0.14) (2025-03-05)


### Bug Fixes

* **wallet-connect:** error handling for wallet not connected ([8e931b3](https://github.com/Squads-Protocol/public-v4-client/commit/8e931b33d8e39628d8e633037aadb0140286279e))

## [1.0.13](https://github.com/Squads-Protocol/public-v4-client/compare/v1.0.12...v1.0.13) (2025-03-05)


### Bug Fixes

* **transactions:** if page less than 1, set to 1 ([335551f](https://github.com/Squads-Protocol/public-v4-client/commit/335551f868e7b5770e0a24763442feed033ea2d9))

## [1.0.12](https://github.com/Squads-Protocol/public-v4-client/compare/v1.0.11...v1.0.12) (2025-03-05)


### Bug Fixes

* **transactions:** stale label in status ([52b5de3](https://github.com/Squads-Protocol/public-v4-client/commit/52b5de39c06b507e20115df23501703fc8334777))

## [1.0.11](https://github.com/Squads-Protocol/public-v4-client/compare/v1.0.10...v1.0.11) (2025-03-05)


### Bug Fixes

* **transactions:** show (stale) for deprecated txs ([a4ba9eb](https://github.com/Squads-Protocol/public-v4-client/commit/a4ba9ebfb902a3fc00b0ac7802351065f559cd67))

## [1.0.10](https://github.com/Squads-Protocol/public-v4-client/compare/v1.0.9...v1.0.10) (2025-03-05)


### Bug Fixes

* **transactions:** set page list to 10 ([f3ccd6d](https://github.com/Squads-Protocol/public-v4-client/commit/f3ccd6d9313468c6334312ad289537338aa210c6))

## [1.0.9](https://github.com/Squads-Protocol/public-v4-client/compare/v1.0.8...v1.0.9) (2025-03-05)


### Bug Fixes

* **vault-select:** added all 256 vaults ([09e8ebf](https://github.com/Squads-Protocol/public-v4-client/commit/09e8ebfdae739549edf9a85a323ab47669f90cd8))

## [1.0.8](https://github.com/Squads-Protocol/public-v4-client/compare/v1.0.7...v1.0.8) (2025-03-05)


### Bug Fixes

* **switch-squad:** added text to switch squads ([95b9c18](https://github.com/Squads-Protocol/public-v4-client/commit/95b9c18cbc9b37f6947178cc320b66805ec71359))

## [1.0.7](https://github.com/Squads-Protocol/public-v4-client/compare/v1.0.6...v1.0.7) (2025-03-05)


### Bug Fixes

* **add-member:** added check to see if already exists ([54266eb](https://github.com/Squads-Protocol/public-v4-client/commit/54266ebb3f31fad0f8df562019e9919671abf017))

## [1.0.6](https://github.com/Squads-Protocol/public-v4-client/compare/v1.0.5...v1.0.6) (2025-03-05)


### Bug Fixes

* **threshold:** threshold form cleanup ([3041073](https://github.com/Squads-Protocol/public-v4-client/commit/3041073f2087b75b52beb6dab365e9b8083db1c6))

## [1.0.5](https://github.com/Squads-Protocol/public-v4-client/compare/v1.0.4...v1.0.5) (2025-03-05)


### Bug Fixes

* **permissions:** human readable from bitmask ([b5deca6](https://github.com/Squads-Protocol/public-v4-client/commit/b5deca69dec3313f988207fc07d1e3d3f09525af))

## [1.0.4](https://github.com/Squads-Protocol/public-v4-client/compare/v1.0.3...v1.0.4) (2025-03-05)


### Bug Fixes

* **explorer:** custom explorer link support ([956fd85](https://github.com/Squads-Protocol/public-v4-client/commit/956fd85033679cebaeac95abdac9b7cc01fe6c0d))
* **remove-member:** added access hook on remove member ([3b996a5](https://github.com/Squads-Protocol/public-v4-client/commit/3b996a5396565168b51bc45dd837165a5ffaece2))

## [1.0.3](https://github.com/Squads-Protocol/public-v4-client/compare/v1.0.2...v1.0.3) (2025-03-05)


### Bug Fixes

* **pagination:** fixed tx pagination on search/hash ([1d3ceef](https://github.com/Squads-Protocol/public-v4-client/commit/1d3ceef995fd3bd24bacd20c4e5c29677ad955c8))

## [1.0.2](https://github.com/Squads-Protocol/public-v4-client/compare/v1.0.1...v1.0.2) (2025-03-05)


### Bug Fixes

* **access:** useAccess hook added for member check ([a738957](https://github.com/Squads-Protocol/public-v4-client/commit/a738957f6cca520f4cf20a3847bcc3a0beb1c4df))

## [1.0.1](https://github.com/Squads-Protocol/public-v4-client/compare/v1.0.0...v1.0.1) (2025-03-05)


### Bug Fixes

* **hash-router:** added hashrouter for routes ([bfa3f4a](https://github.com/Squads-Protocol/public-v4-client/commit/bfa3f4a3499c320716a4e37e14c2fcd0c65d3b81))

# 1.0.0 (2025-03-05)


### Bug Fixes

* **cleanup:** unused directives and semver ([ee1258f](https://github.com/Squads-Protocol/public-v4-client/commit/ee1258ffa741a0946475c5f2cc725869e94cead4))


### Features

* **first:** initial setup ([22d6179](https://github.com/Squads-Protocol/public-v4-client/commit/22d61794e69076609667a368b7941a2da9ffa6a0))
* **manifest:** added build manifest.json ([f2bf41f](https://github.com/Squads-Protocol/public-v4-client/commit/f2bf41fd13d7db0c161df5c9ec582e2dd3421c0b))
