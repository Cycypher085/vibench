-- API 106. sqlite3 .dump of an empty Server database through 20261212134500_coordinator_entry_refs.
-- Freeze the old schema and Drizzle history here so openDatabase applies only later migrations.
PRAGMA foreign_keys=OFF;
BEGIN TRANSACTION;
CREATE TABLE __drizzle_migrations (id INTEGER PRIMARY KEY, hash text NOT NULL, created_at numeric, name text, applied_at TEXT);
INSERT INTO __drizzle_migrations VALUES(1,'ecce1af79904ba601822b4289619bdaa2f19b01f6c66b452c31d0e44155875d6',1790588395000,'20260928093955_tired_firebird','2026-12-13T03:00:00.000Z');
INSERT INTO __drizzle_migrations VALUES(2,'da12635f0f80edc11282e528294e9f58855ee760cd4c1caaa2001574f3b7c4e8',1790607264000,'20260928145424_lazy_proudstar','2026-12-13T03:00:00.000Z');
INSERT INTO __drizzle_migrations VALUES(3,'67ea4132c53fa1b94d557c5aba54bbe3a68b419aa30a0bdcd65d662b89715e19',1790738840000,'20260930032720_sessions_per_issue','2026-12-13T03:00:00.000Z');
INSERT INTO __drizzle_migrations VALUES(4,'95b993bf9f0dcc1a035707aba139e9ca82e86769950eca29eae7d145dfa0f554',1790746567000,'20260930053607_session_auto_resume','2026-12-13T03:00:00.000Z');
INSERT INTO __drizzle_migrations VALUES(5,'6da94fd573fcd608d3446c377db90cec68ccb48993dff3f1507c1376bf8cd0c8',1790779617000,'20260930144657_plan_as_issue_item','2026-12-13T03:00:00.000Z');
INSERT INTO __drizzle_migrations VALUES(6,'58cc9069d40532ea1ea3e83129bf7bac8bb0cccfbd68de3601a2270cbdab7c9f',1791511790000,'20261009020950_previous_ultimates','2026-12-13T03:00:00.000Z');
INSERT INTO __drizzle_migrations VALUES(7,'b4a5ad1ef32605a65324a14e1b267e227de87182c225a66ea218aa4a58d5a477',1791523324000,'20261009052204_futuristic_meggan','2026-12-13T03:00:00.000Z');
INSERT INTO __drizzle_migrations VALUES(8,'d30fd7f5db513e36a12ac79277c190a52f6ee42d06517622d95bdc55a80273ef',1791532800000,'20261009080000_issue_categories','2026-12-13T03:00:00.000Z');
INSERT INTO __drizzle_migrations VALUES(9,'fd65ab67b5ffa3ed7b726c3a41bffd3d906fe37ff59775e39c54c96f2224025f',1791541661000,'20261009102741_greedy_saracen','2026-12-13T03:00:00.000Z');
INSERT INTO __drizzle_migrations VALUES(10,'c6642801253de51ef5983c7b8fdfd3b06598c4189daac957a8327a63fd80cf89',1791711983000,'20261011094623_session_continuation_index','2026-12-13T03:00:00.000Z');
INSERT INTO __drizzle_migrations VALUES(11,'bb0f064502ee3e5b61f563b20463b187b3ac843076cb4b418159ecd1362cbd93',1791903911000,'20261013150511_workbench_foundation','2026-12-13T03:00:00.000Z');
INSERT INTO __drizzle_migrations VALUES(12,'dd6246e4bcde850f039ffa2128d13db63a1d126bcd149eed5e9c4badb99bdc1b',1792135430000,'20261016072350_overrated_warstar','2026-12-13T03:00:00.000Z');
INSERT INTO __drizzle_migrations VALUES(13,'4c5ef005447e093a7e9059c38160a4ba556ef52b3d1dd641b4a5254b64bc7a30',1792509750000,'20261020152230_even_ricochet','2026-12-13T03:00:00.000Z');
INSERT INTO __drizzle_migrations VALUES(14,'89dd2bc67274c0c1fbade9ec484437bf32fe69cb5bd811e120158556180bf074',1792577334000,'20261021100854_aromatic_steve_rogers','2026-12-13T03:00:00.000Z');
INSERT INTO __drizzle_migrations VALUES(15,'1b6e4977ef61469ad621582bb2c8766d042d624ffe17e572984418a2d4d29c8f',1792584584000,'20261021120944_stiff_jasper_sitwell','2026-12-13T03:00:00.000Z');
INSERT INTO __drizzle_migrations VALUES(16,'034a7b1bc813008b56b6820e594f65c38874cf5260c9e9f640323bc28f904c7f',1792663591000,'20261022100631_worktree_issues','2026-12-13T03:00:00.000Z');
INSERT INTO __drizzle_migrations VALUES(17,'1303e462d33d41e18e9c4438f935c0559cc16a9c462428bb13a2bacc97396d63',1792771427000,'20261023160347_session_naming','2026-12-13T03:00:00.000Z');
INSERT INTO __drizzle_migrations VALUES(18,'b8b4bb9b451aad3997f5a9c411a649e12a11b88cda4e53a3e97362f077e919fe',1792827730000,'20261024074210_session_summary','2026-12-13T03:00:00.000Z');
INSERT INTO __drizzle_migrations VALUES(19,'2fe89ce5e603e1f8be79bca2e7e4309e94da7e8ac9f1b0ea7d31ca91dfae5c2a',1792856461000,'20261024154101_agent_acceptance','2026-12-13T03:00:00.000Z');
INSERT INTO __drizzle_migrations VALUES(20,'f5410fcb5c8dab8b43f6b945f2ec526342b5fc782cdeaed78b6ebbee44f47be3',1793059485000,'20261027000445_session_context_usage','2026-12-13T03:00:00.000Z');
INSERT INTO __drizzle_migrations VALUES(21,'6ce29d7963e985bf5815e9f9e69c035434544085d688c0a89782af5b2d5f738e',1793102400000,'20261027120000_self_acceptance_note','2026-12-13T03:00:00.000Z');
INSERT INTO __drizzle_migrations VALUES(22,'4ddce2804fdeae4ba3b84aaf72488dae27ab6f03607cf3c1715fba0d75ec873a',1793106000000,'20261027130000_self_acceptance_files','2026-12-13T03:00:00.000Z');
INSERT INTO __drizzle_migrations VALUES(23,'e7fc7e0bde5ad288937aac25bc87aae8eeccea2df5f50e606e4ee0ae5a847080',1793113200000,'20261027150000_acceptance_turns','2026-12-13T03:00:00.000Z');
INSERT INTO __drizzle_migrations VALUES(24,'0b1cfc1e936367065a6340c3b4da1e0ebcfec26bd32910d515ef7a57156c2490',1793116800000,'20261027160000_acceptance_boundaries','2026-12-13T03:00:00.000Z');
INSERT INTO __drizzle_migrations VALUES(25,'54c710c46f118eae0b21cca3c41cd05b90c69afc7b4f45c001130c4e4bacdb85',1793120400000,'20261027170000_follow_up_sessions','2026-12-13T03:00:00.000Z');
INSERT INTO __drizzle_migrations VALUES(26,'055cadeaabd472635e4902617997b55821e9a7a58e0c97973e53237c48927c8d',1793124000000,'20261027180000_review_submissions','2026-12-13T03:00:00.000Z');
INSERT INTO __drizzle_migrations VALUES(27,'257de12c5f55934d432b72a5696da72ea4aec7e2eb1f3bcbf6fe735c63399867',1793194651000,'20261028133731_passkeys','2026-12-13T03:00:00.000Z');
INSERT INTO __drizzle_migrations VALUES(28,'80c7b2803debdcbda2ae33ff43d4f5607771b07fb42c5c5d9899b9a55c1a7839',1793197302000,'20261028142142_web_push','2026-12-13T03:00:00.000Z');
INSERT INTO __drizzle_migrations VALUES(29,'24dd2e357699f44591e5041796835e3353bc67943bdd0c331771ffee8570841b',1793606981000,'20261102080941_pairing_hosts','2026-12-13T03:00:00.000Z');
INSERT INTO __drizzle_migrations VALUES(30,'6fd132a8a883b829a302ba6341e9b992e54211d2c02eae79ccf8c083704b8fdd',1793631030000,'20261102145030_push_scopes','2026-12-13T03:00:00.000Z');
INSERT INTO __drizzle_migrations VALUES(31,'730e474f1491ddd479cbab6045973468181d62469344ec84eb492826739f18f6',1793669487000,'20261103013127_login_verification','2026-12-13T03:00:00.000Z');
INSERT INTO __drizzle_migrations VALUES(32,'815adeecb88f609bbcff398c440cb2ede4b6ace4ecefeb02f8c4e8080bf86b39',1793718980000,'20261103151620_claude_runtime','2026-12-13T03:00:00.000Z');
INSERT INTO __drizzle_migrations VALUES(33,'58e0345192e1d91e07130cd029ba6d7a324f18e42581d6332408bc5117a77f28',1793800038000,'20261104134718_acceptance_plans','2026-12-13T03:00:00.000Z');
INSERT INTO __drizzle_migrations VALUES(34,'5e105f3d2a7ec743bdc5532b18b4dbbcd01d489237aa979d11543dadc09a2217',1793806337000,'20261104153217_issue_attachments','2026-12-13T03:00:00.000Z');
INSERT INTO __drizzle_migrations VALUES(35,'9a60e13eaef8cc6ecfd90d9e1b877eb5261cde8e31bec49e4cdf89c252b2e032',1793849505000,'20261105033145_quota_session_optional','2026-12-13T03:00:00.000Z');
INSERT INTO __drizzle_migrations VALUES(36,'a73768797c2c56fb2ea90c9516b6dc0550fc04430ff6a6940eb90917a8c40094',1793866166000,'20261105080926_windy_blindfold','2026-12-13T03:00:00.000Z');
INSERT INTO __drizzle_migrations VALUES(37,'205138975896c6660f8f5dc451de793f3ca8ce39140c719c28757c5ea9d67e2e',1793936426000,'20261106034026_issue_numbers','2026-12-13T03:00:00.000Z');
INSERT INTO __drizzle_migrations VALUES(38,'6c2dcb055fba35637ea7cd404344fd88a77e3b2821ad49b68d45b17e42be1cb4',1793954782000,'20261106084622_herdr','2026-12-13T03:00:00.000Z');
INSERT INTO __drizzle_migrations VALUES(39,'cfb9d0644cbf059d012489a9e02feb1bcd4d5d70a5d3a7a198a84f8b1b766f94',1794067041000,'20261107155721_reporter','2026-12-13T03:00:00.000Z');
INSERT INTO __drizzle_migrations VALUES(40,'4b716ce1638cc5d5d20a0612a409d577fea45d6cd76baa81e22ad5246b5ada8b',1794195612000,'20261109034012_to_merge','2026-12-13T03:00:00.000Z');
INSERT INTO __drizzle_migrations VALUES(41,'9837cf3c41a97b6f10cb9c7e06e5a01f4e790f666fdcabac102bdbdd73448cd0',1794210400000,'20261109074640_session_kinds','2026-12-13T03:00:00.000Z');
INSERT INTO __drizzle_migrations VALUES(42,'3cebdce1a56738327c3179a1715c54e45d30f508f1abcf029aefcda362dc4199',1794277615000,'20261110022655_file_layer','2026-12-13T03:00:00.000Z');
INSERT INTO __drizzle_migrations VALUES(43,'2c829b4f7afbf78bdedd86c50f9354a3f243f3ea09e536fa158c617022f30482',1794286082000,'20261110044802_submissions','2026-12-13T03:00:00.000Z');
INSERT INTO __drizzle_migrations VALUES(44,'8d1c924c97ce202548cd1121f131d6d57354aa845fe5cb64048841a39116921e',1794330118000,'20261110170158_appearance_settings','2026-12-13T03:00:00.000Z');
INSERT INTO __drizzle_migrations VALUES(45,'6298340edaf8640da63b1ffc628f5760f742c591a92120e10415a80b71286a09',1794367015000,'20261111031655_issue_choices','2026-12-13T03:00:00.000Z');
INSERT INTO __drizzle_migrations VALUES(46,'ffc0ab4404b7a1eae7c06193b7b61357b172f3b6a08bbc7b0ac37454cd20d9b2',1794406126000,'20261111140846_plan_version_ended_as','2026-12-13T03:00:00.000Z');
INSERT INTO __drizzle_migrations VALUES(47,'2afe63265aaf9f76da3bc39faef967018d24d97a3872b9abed6dbd234b0501e9',1794425284000,'20261111192804_auto_queue','2026-12-13T03:00:00.000Z');
INSERT INTO __drizzle_migrations VALUES(48,'ea20fd0fd0bba06d67287ca31656b691fec4c116f25bf894ef18eea6137f906f',1794455965000,'20261112035925_pending_report','2026-12-13T03:00:00.000Z');
INSERT INTO __drizzle_migrations VALUES(49,'3e850b131e9d0c953c32dde475491997e22be5bf9facf4eab8940f58bff65616',1794479045000,'20261112102405_background_wait','2026-12-13T03:00:00.000Z');
INSERT INTO __drizzle_migrations VALUES(50,'5b828dc1701f09244d83a85b7431a6225cf3b73ab0043d25f3f46cd5e90a8114',1794567516000,'20261113105836_vibench_home','2026-12-13T03:00:00.000Z');
INSERT INTO __drizzle_migrations VALUES(51,'73f612d07bcfd674a0762ffb6c43c147843a50bffa3ac1320b81f2f7c9596019',1794576151000,'20261113132231_pairing_adopt','2026-12-13T03:00:00.000Z');
INSERT INTO __drizzle_migrations VALUES(52,'90b0614ae435aa90266468d643f84f1b49731ef32d33980743db25535fdbded0',1794716680000,'20261115042440_idle_release','2026-12-13T03:00:00.000Z');
INSERT INTO __drizzle_migrations VALUES(53,'5fb3f55e4dde124462df61f25bb1b325e8f309199938ff9709ab11d8765d2501',1794721434000,'20261115054354_device_samples','2026-12-13T03:00:00.000Z');
INSERT INTO __drizzle_migrations VALUES(54,'90b1e116e22ab92060cbe6991679a82d6125452564c13ea48804b196434a46fc',1794732517000,'20261115084837_plan_artifact_versions','2026-12-13T03:00:00.000Z');
INSERT INTO __drizzle_migrations VALUES(55,'79eeff2b6729b46412829e05f389cce87514f99cd6b3856350c89b2ab57cb797',1794820232000,'20261116091032_agent_preset_usage','2026-12-13T03:00:00.000Z');
INSERT INTO __drizzle_migrations VALUES(56,'50a82a9544da86b72ca035716cbd3ea9b824d9dfca4094676b37b6a7dc5c1708',1794843122000,'20261116153202_issue_choice_preset_usage','2026-12-13T03:00:00.000Z');
INSERT INTO __drizzle_migrations VALUES(57,'f08395a2cd031b2e2f0a5ac4d63a69e39d16113aea7543b3e3ac1d56ab31ade1',1794993276000,'20261118091436_verification_terms','2026-12-13T03:00:00.000Z');
INSERT INTO __drizzle_migrations VALUES(58,'ba4855426a18c886b5236a450424f898380e4c8dbec70e48cd9b53b627a17e2b',1794996651000,'20261118101051_verification_history','2026-12-13T03:00:00.000Z');
INSERT INTO __drizzle_migrations VALUES(59,'4fb28e0089c0c23382bc6f8b41fc62a4c6f429b3dbabc1d51ab9a6b2d4008df4',1795006092000,'20261118124812_cli_clients','2026-12-13T03:00:00.000Z');
INSERT INTO __drizzle_migrations VALUES(60,'3ca3da3fd1a0ec009dfb93f4c79800919575693f36dd8e81a1e3220a28e58d33',1795050321000,'20261119010521_attachment_upload_owner','2026-12-13T03:00:00.000Z');
INSERT INTO __drizzle_migrations VALUES(61,'5855e0f24be8848cf1a0126a5bf0b81944529c0e0a6ead9c256152da61e5840c',1795101709000,'20261119152149_background_stop_not_attention','2026-12-13T03:00:00.000Z');
INSERT INTO __drizzle_migrations VALUES(62,'0cfd4761b9df7bee389f8378ce4197158441d2887d8f26941c5089f40d50efcd',1795104200000,'20261119160320_session_compaction','2026-12-13T03:00:00.000Z');
INSERT INTO __drizzle_migrations VALUES(63,'c1f286149ccf44ead0e34b718a49b945e31ad7419f95b2693c056368c1684d77',1795415772000,'20261123063612_session_goals','2026-12-13T03:00:00.000Z');
INSERT INTO __drizzle_migrations VALUES(64,'5aa17e7bfbe0f59450e80797f7815149c95df7b2a0ad4b02cb4a8df399e071ca',1795528900000,'20261124140140_item_last_version','2026-12-13T03:00:00.000Z');
INSERT INTO __drizzle_migrations VALUES(65,'b42215da2763707cbf8efa0c9d14d34a157df3db36f1a67bdeaa0503c3db3034',1796118681000,'20261201095121_sessions_package','2026-12-13T03:00:00.000Z');
INSERT INTO __drizzle_migrations VALUES(66,'872bc0db32c702327b97f02e4f1d5b2f8344291b412fec4876c60df78ca4b030',1796128622000,'20261201123702_interrupt_seq','2026-12-13T03:00:00.000Z');
INSERT INTO __drizzle_migrations VALUES(67,'79f10e24f65fc1a7a2075caf0e6d6ce0acec7ab98f0e3de965db32e7fc404d17',1796133005000,'20261201135005_sessions_recovery','2026-12-13T03:00:00.000Z');
INSERT INTO __drizzle_migrations VALUES(68,'ea22f7da5504baf83de3ec5e8f144a91d19c846a811a0bd77826f16677b2e636',1796205911000,'20261202100511_coordinator','2026-12-13T03:00:00.000Z');
INSERT INTO __drizzle_migrations VALUES(69,'200133187a01ed515c1267617811b8609fb6834782f8020b020d5faaed85c737',1796213506000,'20261202121146_input_history','2026-12-13T03:00:00.000Z');
INSERT INTO __drizzle_migrations VALUES(70,'0d8504e58c1c0ffcd3af02d6519cab0e9ba023268bebb5a07c108e65f3324fb2',1796270130000,'20261203035530_remove_worker_charter','2026-12-13T03:00:00.000Z');
INSERT INTO __drizzle_migrations VALUES(71,'84c191a3263666a66bb93e508aff7ff6a3af6f83f5266a3b1129f4c5e79d8c0b',1796346380000,'20261204010620_task_notes','2026-12-13T03:00:00.000Z');
INSERT INTO __drizzle_migrations VALUES(72,'ff09e7da67e829184a9473c5eb340743b417338279df3eb996061e472984fdd3',1796350350000,'20261204021230_coordinator_ended_at','2026-12-13T03:00:00.000Z');
INSERT INTO __drizzle_migrations VALUES(73,'c3c43cad5fc8d2ecd7b164c3ac28183659a8fb80c88eac526598f0981084681e',1796362739000,'20261204053859_coordinator_questions','2026-12-13T03:00:00.000Z');
INSERT INTO __drizzle_migrations VALUES(74,'cb8727c81d29d9c2ab222bd008a230382a45827d5aec7ce4e49fd25a0f622f79',1796363906000,'20261204055826_claude_api_credentials','2026-12-13T03:00:00.000Z');
INSERT INTO __drizzle_migrations VALUES(75,'bcdc0bfc67dabb4bc1f974e7ab37b9b8137dcf064a686851b69d0caedc3d98f0',1796369290000,'20261204072810_claude_provider_sessions','2026-12-13T03:00:00.000Z');
INSERT INTO __drizzle_migrations VALUES(76,'80380907c8dd5cdc1650eee00f5ae76a796741445bf9a863585bdc7ec8ddf81e',1796369919000,'20261204073839_coordinator_claude_provider','2026-12-13T03:00:00.000Z');
INSERT INTO __drizzle_migrations VALUES(77,'80c9f4ea4446038e8931088f598042761f25bdc71753b7513de910667b80a6b3',1796663252000,'20261207170732_coordinator_files','2026-12-13T03:00:00.000Z');
INSERT INTO __drizzle_migrations VALUES(78,'9e8ad235507570e96eb6c78e681ce479600c998b4cc4da18fdfb8865998733f6',1796780333000,'20261209013853_input_ids','2026-12-13T03:00:00.000Z');
INSERT INTO __drizzle_migrations VALUES(79,'c90e1a0e0eb9760618a58b1329d73a88e334c5b6805a141264adbb9640cf725a',1796795370000,'20261209054930_sessions_replica','2026-12-13T03:00:00.000Z');
INSERT INTO __drizzle_migrations VALUES(80,'39e6da8d88986345d439e0b565f00518e4ecd58c3c8bcef7153d87f72c94a36a',1796833744000,'20261209162904_issue_sessions_columns','2026-12-13T03:00:00.000Z');
INSERT INTO __drizzle_migrations VALUES(81,'c59555f2e985ded6b74b90a9d45b9fec6f91906c7d7bde20f27872f1ca0bdca4',1796857983000,'20261209231303_issue_sessions_reads','2026-12-13T03:00:00.000Z');
INSERT INTO __drizzle_migrations VALUES(82,'d68b784500b511754280cf57c28c2eb837e453e33d39e5801fd361695475ef39',1796901414000,'20261210111654_issue_sessions_switch','2026-12-13T03:00:00.000Z');
INSERT INTO __drizzle_migrations VALUES(83,'7b956d9dd8d47fce7991345f741d617073a1af01fe6e7d93aafe386ef3ceb560',1796931301000,'20261210193501_coordinator_recovery','2026-12-13T03:00:00.000Z');
INSERT INTO __drizzle_migrations VALUES(84,'d587e5285095b69190aef987b60d39bcb6cff07cc7d342d057f840179f21def8',1796961887000,'20261211040447_coordinator_clocks','2026-12-13T03:00:00.000Z');
INSERT INTO __drizzle_migrations VALUES(85,'c9b0d6296830cfe43c15a195707cd96355e24414312fa26e65adb76b75023b7d',1796979604000,'20261211090004_worker_tasks_after','2026-12-13T03:00:00.000Z');
INSERT INTO __drizzle_migrations VALUES(86,'f7d47ebb58f888cfb63655e8678c6620e72565544ec5df488645cb0f93efddb8',1797065108000,'20261212084508_coordinator_mobile','2026-12-13T03:00:00.000Z');
INSERT INTO __drizzle_migrations VALUES(87,'d1d7ef1bfbcea75a11bea69261657a3cd1f9c64f09fdc080c7cb0c8b428788c5',1797083100000,'20261212134500_coordinator_entry_refs','2026-12-13T03:00:00.000Z');
CREATE TABLE `issue_dependencies` (
	`issueId` text NOT NULL,
	`dependsOnIssueId` text NOT NULL,
	CONSTRAINT `issue_dependencies_pk` PRIMARY KEY(`issueId`, `dependsOnIssueId`),
	CONSTRAINT `fk_issue_dependencies_issueId_issues_id_fk` FOREIGN KEY (`issueId`) REFERENCES `issues`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_issue_dependencies_dependsOnIssueId_issues_id_fk` FOREIGN KEY (`dependsOnIssueId`) REFERENCES `issues`(`id`)
);
CREATE TABLE `logins` (
	`tokenHash` text PRIMARY KEY,
	`userId` text NOT NULL,
	`createdAt` text NOT NULL,
	`lastSeenAt` text NOT NULL,
	`expiresAt` text NOT NULL, `passkeyId` text REFERENCES passkeys(id) ON DELETE CASCADE, `verifiedAt` text,
	CONSTRAINT `fk_logins_userId_users_id_fk` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE CASCADE
);
CREATE TABLE `projects` (
	`id` text PRIMARY KEY,
	`deviceId` text NOT NULL,
	`name` text NOT NULL,
	`path` text NOT NULL,
	`currentBranch` text,
	`createdAt` text NOT NULL, lastIssueNumber integer DEFAULT 0 NOT NULL,
	CONSTRAINT `fk_projects_deviceId_devices_id_fk` FOREIGN KEY (`deviceId`) REFERENCES `devices`(`id`)
);
CREATE TABLE `users` (
	`id` text PRIMARY KEY,
	`username` text NOT NULL UNIQUE,
	`passwordHash` text NOT NULL,
	`createdAt` text NOT NULL,
	`updatedAt` text NOT NULL
);
CREATE TABLE `issue_item_versions` (
	`id` text PRIMARY KEY,
	`issueItemId` text NOT NULL,
	`version` integer NOT NULL,
	`content` text NOT NULL,
	`filePath` text,
	`sessionId` text,
	`requestId` text,
	`annotations` text NOT NULL,
	`comment` text,
	`decision` text,
	`decidedAt` text,
	`executionSessionId` text,
	`createdAt` text NOT NULL,
	`updatedAt` text NOT NULL, `fileId` text REFERENCES files(id), `endedAs` text, `artifactVersions` text,
	CONSTRAINT `fk_issue_item_versions_issueItemId_issue_items_id_fk` FOREIGN KEY (`issueItemId`) REFERENCES `issue_items`(`id`),
	CONSTRAINT `fk_issue_item_versions_sessionId_sessions_id_fk` FOREIGN KEY (`sessionId`) REFERENCES `sessions`(`id`),
	CONSTRAINT `fk_issue_item_versions_executionSessionId_sessions_id_fk` FOREIGN KEY (`executionSessionId`) REFERENCES `sessions`(`id`)
);
CREATE TABLE `issue_items` (
	`id` text PRIMARY KEY,
	`issueId` text NOT NULL,
	`type` text NOT NULL,
	`createdAt` text NOT NULL,
	`updatedAt` text NOT NULL, `name` text, `lastVersion` integer DEFAULT 0 NOT NULL,
	CONSTRAINT `fk_issue_items_issueId_issues_id_fk` FOREIGN KEY (`issueId`) REFERENCES `issues`(`id`)
);
CREATE TABLE `categories` (
	`id` text PRIMARY KEY,
	`projectId` text NOT NULL,
	`name` text NOT NULL,
	`type` text NOT NULL,
	`description` text NOT NULL,
	`position` integer NOT NULL,
	`createdAt` text NOT NULL,
	`updatedAt` text NOT NULL,
	CONSTRAINT `fk_categories_projectId_projects_id_fk` FOREIGN KEY (`projectId`) REFERENCES `projects`(`id`)
);
CREATE TABLE `agent_presets` (
	`userId` text PRIMARY KEY,
	`presets` text NOT NULL,
	CONSTRAINT `fk_agent_presets_userId_users_id_fk` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE CASCADE
);
CREATE TABLE `device_access` (
	`subDeviceId` text NOT NULL,
	`masterDeviceId` text NOT NULL,
	`state` text NOT NULL,
	`hostKeys` text NOT NULL,
	`authorizedAt` text NOT NULL,
	CONSTRAINT `device_access_pk` PRIMARY KEY(`subDeviceId`, `masterDeviceId`),
	CONSTRAINT `fk_device_access_subDeviceId_devices_id_fk` FOREIGN KEY (`subDeviceId`) REFERENCES `devices`(`id`),
	CONSTRAINT `fk_device_access_masterDeviceId_devices_id_fk` FOREIGN KEY (`masterDeviceId`) REFERENCES `devices`(`id`)
);
CREATE TABLE `device_agents` (
	`deviceId` text NOT NULL,
	`agent` text NOT NULL,
	`installed` integer NOT NULL,
	`version` text,
	`authenticated` integer NOT NULL,
	`account` text,
	`checkedAt` text NOT NULL,
	CONSTRAINT `device_agents_pk` PRIMARY KEY(`deviceId`, `agent`),
	CONSTRAINT `fk_device_agents_deviceId_devices_id_fk` FOREIGN KEY (`deviceId`) REFERENCES `devices`(`id`)
);
CREATE TABLE `pairing_codes` (
	`id` text PRIMARY KEY,
	`codeHash` text NOT NULL UNIQUE,
	`name` text,
	`createdAt` text NOT NULL,
	`expiresAt` text NOT NULL,
	`usedAt` text,
	`deviceId` text, `adoptDeviceId` text REFERENCES devices(id),
	CONSTRAINT `fk_pairing_codes_deviceId_devices_id_fk` FOREIGN KEY (`deviceId`) REFERENCES `devices`(`id`)
);
CREATE TABLE `project_workspaces` (
	`projectId` text NOT NULL,
	`deviceId` text NOT NULL,
	`path` text NOT NULL,
	`preparedAt` text NOT NULL,
	CONSTRAINT `project_workspaces_pk` PRIMARY KEY(`projectId`, `deviceId`),
	CONSTRAINT `fk_project_workspaces_projectId_projects_id_fk` FOREIGN KEY (`projectId`) REFERENCES `projects`(`id`),
	CONSTRAINT `fk_project_workspaces_deviceId_devices_id_fk` FOREIGN KEY (`deviceId`) REFERENCES `devices`(`id`)
);
CREATE TABLE IF NOT EXISTS "devices" (
	`tokenHash` text UNIQUE,
	`removedAt` text,
	`home` text,
	`sshPublicKey` text,
	`sshTarget` text,
	`claudeProxy` text,
	`autoUpdate` integer DEFAULT false NOT NULL,
	`upgradeFrom` text,
	`upgradeSince` text,
	`checkReport` text,
	`id` text PRIMARY KEY,
	`name` text NOT NULL,
	`version` text NOT NULL,
	`os` text NOT NULL,
	`arch` text NOT NULL,
	`claudePath` text,
	`claudeVersion` text,
	`claudeGuard` text,
	`createdAt` text NOT NULL,
	`lastConnectedAt` text,
	`lastDisconnectedAt` text
, `hostname` text, `herdr` text, `vibenchHome` text);
CREATE TABLE `issue_worktrees` (
	`issueId` text PRIMARY KEY,
	`deviceId` text NOT NULL,
	`path` text NOT NULL,
	`branch` text NOT NULL,
	`target` text NOT NULL,
	`baseCommit` text NOT NULL,
	`createdAt` text NOT NULL,
	`updatedAt` text NOT NULL,
	`recycledAt` text,
	`branchDeleted` integer,
	`preservedPath` text,
	`observation` text,
	`problem` text,
	CONSTRAINT `fk_issue_worktrees_issueId_issues_id_fk` FOREIGN KEY (`issueId`) REFERENCES `issues`(`id`),
	CONSTRAINT `fk_issue_worktrees_deviceId_devices_id_fk` FOREIGN KEY (`deviceId`) REFERENCES `devices`(`id`)
);
CREATE TABLE `prompts` (
	`userId` text NOT NULL,
	`key` text NOT NULL,
	`content` text NOT NULL,
	`updatedAt` text NOT NULL,
	CONSTRAINT `prompts_pk` PRIMARY KEY(`userId`, `key`),
	CONSTRAINT `fk_prompts_userId_users_id_fk` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE CASCADE
);
CREATE TABLE `session_templates` (
	`id` text PRIMARY KEY,
	`userId` text NOT NULL,
	`title` text NOT NULL,
	`sessionName` text NOT NULL,
	`content` text NOT NULL,
	`createdAt` text NOT NULL,
	`updatedAt` text NOT NULL,
	CONSTRAINT `fk_session_templates_userId_users_id_fk` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS "sessions" (
	`systemAppend` text,
	`deliveryBranch` text,
	`deliveryCommit` text,
	`deliveryCommittedAt` text,
	`id` text PRIMARY KEY,
	`issueId` text NOT NULL,
	`previousSessionId` text,
	`deviceId` text NOT NULL,
	`role` text NOT NULL,
	`cwd` text NOT NULL,
	`prompt` text NOT NULL,
	`planMode` integer NOT NULL,
	`name` text NOT NULL,
	`title` text,
	`source` text NOT NULL,
	`sessionNote` text,
	`agent` text DEFAULT 'claude' NOT NULL,
	`model` text,
	`effort` text,
	`observedModel` text,
	`agentSessionId` text,
	`transcriptPath` text,
	`status` text NOT NULL,
	`turnActive` integer DEFAULT false NOT NULL,
	`backgroundTasks` integer DEFAULT 0 NOT NULL,
	`interruptPending` integer DEFAULT false NOT NULL,
	`rateLimit` text,
	`usageLimit` text,
	`autoResume` text,
	`autoResumedAt` text,
	`lastSeq` integer DEFAULT 0 NOT NULL,
	`turnCount` integer DEFAULT 0 NOT NULL,
	`endReason` text,
	`exitCode` integer,
	`errorMessage` text,
	`errorDetail` text,
	`createdAt` text NOT NULL,
	`updatedAt` text NOT NULL,
	`startedAt` text,
	`endedAt` text, `summary` text, `summaryPath` text, `summaryStatus` text, `summaryError` text, `summaryReadAt` text, `summaryTruncated` integer DEFAULT false NOT NULL, `summarySideSessionId` text REFERENCES sessions(id), `contextUsage` text, `claudeRuntime` text, "verificationPlanVersionId" text REFERENCES issue_item_versions(id), `promptImages` text, `reportStatus` text, `reportError` text, `reportTurn` integer, `subjectSessionId` text REFERENCES sessions(id), `purpose` text, `writesCode` integer DEFAULT false NOT NULL, `backgroundWaitSince` text, `backgroundStop` text, `idleSince` text, `release` text, `compaction` text, `goal` text, `templateId` text, `provider` text, `authSource` text, `claude_credential_user_id` text, `claude_credential_version` text,
	CONSTRAINT `fk_sessions_issueId_issues_id_fk` FOREIGN KEY (`issueId`) REFERENCES `issues`(`id`),
	CONSTRAINT `fk_sessions_previousSessionId_sessions_id_fk` FOREIGN KEY (`previousSessionId`) REFERENCES `sessions`(`id`),
	CONSTRAINT `fk_sessions_deviceId_devices_id_fk` FOREIGN KEY (`deviceId`) REFERENCES `devices`(`id`)
);
CREATE TABLE `side_agent_settings` (
	`userId` text PRIMARY KEY,
	`agent` text NOT NULL,
	`model` text NOT NULL,
	`effort` text, `provider` text,
	CONSTRAINT `fk_side_agent_settings_userId_users_id_fk` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE CASCADE
);
CREATE TABLE `follow_up_agent_settings` (
  `userId` text NOT NULL,
  `kind` text NOT NULL,
  `agent` text NOT NULL,
  `model` text NOT NULL,
  `effort` text, `provider` text,
  CONSTRAINT `follow_up_agent_settings_pk` PRIMARY KEY(`userId`, `kind`),
  CONSTRAINT `fk_follow_up_agent_settings_userId_users_id_fk` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE CASCADE
);
CREATE TABLE `passkey_links` (
	`id` text PRIMARY KEY,
	`tokenHash` text NOT NULL UNIQUE,
	`createdAt` text NOT NULL,
	`expiresAt` text NOT NULL,
	`usedAt` text,
	`revokedAt` text,
	`passkeyId` text
, `hostId` text, `hostPublicKey` text);
CREATE TABLE `passkeys` (
	`id` text PRIMARY KEY,
	`userId` text NOT NULL,
	`credentialId` text NOT NULL UNIQUE,
	`publicKey` blob NOT NULL,
	`counter` integer NOT NULL,
	`transports` text NOT NULL,
	`deviceType` text NOT NULL,
	`backedUp` integer NOT NULL,
	`rpId` text NOT NULL,
	`name` text NOT NULL,
	`createdAt` text NOT NULL,
	`lastUsedAt` text, `userHandle` text NOT NULL, `hostId` text NOT NULL,
	CONSTRAINT `fk_passkeys_userId_users_id_fk` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE CASCADE
);
CREATE TABLE `push_vapid_keys` (
	`id` text PRIMARY KEY,
	`publicKey` text NOT NULL,
	`privateKey` text NOT NULL,
	`createdAt` text NOT NULL
);
CREATE TABLE IF NOT EXISTS "push_subscriptions" (
	`id` text PRIMARY KEY,
	`userId` text NOT NULL,
	`endpoint` text NOT NULL UNIQUE,
	`p256dh` text NOT NULL,
	`auth` text NOT NULL,
	`name` text NOT NULL,
	`createdAt` text NOT NULL,
	`updatedAt` text NOT NULL,
	`lastSuccessAt` text,
	`lastFailureAt` text,
	`lastFailure` text,
	`deliveryScope` text NOT NULL,
	`hostId` text,
	`passkeyId` text,
	`authorizationRevision` integer NOT NULL,
	CONSTRAINT `fk_push_subscriptions_userId_users_id_fk` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_push_subscriptions_passkeyId_passkeys_id_fk` FOREIGN KEY (`passkeyId`) REFERENCES `passkeys`(`id`) ON DELETE CASCADE,
	CONSTRAINT "push_subscriptions_scope" CHECK(("deliveryScope" = 'local' AND "hostId" IS NULL AND "passkeyId" IS NULL) OR ("deliveryScope" = 'hosted' AND "hostId" IS NOT NULL AND "passkeyId" IS NOT NULL)),
	CONSTRAINT "push_subscriptions_revision" CHECK("authorizationRevision" >= 1)
);
CREATE TABLE `claude_runtime_settings` (
	`userId` text PRIMARY KEY,
	`settings` text NOT NULL,
	`updatedAt` text NOT NULL,
	CONSTRAINT `fk_claude_runtime_settings_userId_users_id_fk` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE CASCADE
);
CREATE TABLE `attachment_uploads` (
	`id` text PRIMARY KEY,
	`name` text NOT NULL,
	`mime` text NOT NULL,
	`size` integer NOT NULL,
	`sha256` text NOT NULL,
	`bytes` blob NOT NULL,
	`width` integer,
	`height` integer,
	`createdAt` text NOT NULL
, `ownerId` text);
CREATE TABLE IF NOT EXISTS "agent_quota" (
	`deviceId` text NOT NULL,
	`agent` text NOT NULL,
	`account` text DEFAULT '' NOT NULL,
	`window` text NOT NULL,
	`status` text,
	`usedPercent` real,
	`resetsAt` text,
	`observedAt` text NOT NULL,
	`sessionId` text,
	`seq` integer NOT NULL,
	CONSTRAINT `agent_quota_pk` PRIMARY KEY(`deviceId`, `agent`, `account`, `window`),
	CONSTRAINT `fk_agent_quota_deviceId_devices_id_fk` FOREIGN KEY (`deviceId`) REFERENCES `devices`(`id`),
	CONSTRAINT `fk_agent_quota_sessionId_sessions_id_fk` FOREIGN KEY (`sessionId`) REFERENCES `sessions`(`id`)
);
CREATE TABLE IF NOT EXISTS "issues" (
 `number` integer NOT NULL,
 `taskBranch` text NOT NULL,
  id text PRIMARY KEY,
  projectId text NOT NULL REFERENCES projects(id),
  categoryId text NOT NULL REFERENCES categories(id),
  agent text DEFAULT 'claude' NOT NULL,
  model text DEFAULT 'claude-opus-5-5' NOT NULL,
  effort text,
  title text NOT NULL,
  description text NOT NULL,
  planMode integer NOT NULL,
  workspace text NOT NULL,
  extraRequirements text,
  status text NOT NULL,
  errorText text,
  createdAt text NOT NULL,
  updatedAt text NOT NULL
, `attentionReason` text, `attentionSince` text, `attentionActivityId` text, `attentionNote` text, `shelvedReason` text, `shelvedAt` text, `endedAt` text, `deviceId` text REFERENCES devices(id), "verificationAgent" text, "verificationModel" text, "verificationEffort" text, `autoReview` integer DEFAULT 0 NOT NULL, `reviewAgent` text, `reviewModel` text, `reviewEffort` text, `attentionPushedSince` text, `claudeRuntimeOverride` text, "verificationMode" text DEFAULT 'auto' NOT NULL, `toMergeAt` text, `mergeAgent` text, `mergeModel` text, `mergeEffort` text, `initial_kind` text DEFAULT 'default' NOT NULL, `design_skills` integer DEFAULT true NOT NULL, `execute_agent` text, `execute_model` text, `execute_effort` text, `autoMerge` integer DEFAULT false NOT NULL, `mainReleasedAt` text, `mainReclaimedAt` text, `attentionReportId` text, `provider` text, `execute_provider` text, `verificationProvider` text, `reviewProvider` text, `mergeProvider` text);
CREATE TABLE `session_report_files` (
	`reportId` text NOT NULL,
	`position` integer NOT NULL,
	`role` text NOT NULL,
	`path` text NOT NULL,
	`name` text NOT NULL,
	`size` integer NOT NULL,
	`sha256` text NOT NULL,
	`modifiedAt` text,
	`bytes` blob,
	CONSTRAINT `session_report_files_pk` PRIMARY KEY(`reportId`, `position`),
	CONSTRAINT `fk_session_report_files_reportId_session_reports_id_fk` FOREIGN KEY (`reportId`) REFERENCES `session_reports`(`id`)
);
CREATE TABLE `files` (
	`id` text PRIMARY KEY,
	`issueId` text NOT NULL,
	`name` text NOT NULL,
	`mime` text NOT NULL,
	`size` integer NOT NULL,
	`sha256` text NOT NULL,
	`bytes` blob,
	`deviceId` text,
	`path` text,
	`modifiedAt` text,
	`width` integer,
	`height` integer,
	`createdAt` text NOT NULL,
	CONSTRAINT `fk_files_issueId_issues_id_fk` FOREIGN KEY (`issueId`) REFERENCES `issues`(`id`)
);
CREATE TABLE `submissions` (
	`id` text PRIMARY KEY,
	`issueId` text NOT NULL,
	`sessionId` text NOT NULL,
	`kind` text NOT NULL,
	`number` integer NOT NULL,
	`reportId` text,
	`conclusion` text,
	`verdict` text,
	`confirmItems` text,
	`title` text,
	`invalidatedAt` text,
	`createdAt` text NOT NULL,
	CONSTRAINT `fk_submissions_issueId_issues_id_fk` FOREIGN KEY (`issueId`) REFERENCES `issues`(`id`),
	CONSTRAINT `fk_submissions_sessionId_sessions_id_fk` FOREIGN KEY (`sessionId`) REFERENCES `sessions`(`id`),
	CONSTRAINT `fk_submissions_reportId_session_reports_id_fk` FOREIGN KEY (`reportId`) REFERENCES `session_reports`(`id`)
);
CREATE TABLE `submission_files` (
	`submissionId` text NOT NULL,
	`fileId` text NOT NULL,
	`role` text NOT NULL,
	`position` integer NOT NULL,
	CONSTRAINT `submission_files_pk` PRIMARY KEY(`submissionId`, `fileId`),
	CONSTRAINT `fk_submission_files_submissionId_submissions_id_fk` FOREIGN KEY (`submissionId`) REFERENCES `submissions`(`id`),
	CONSTRAINT `fk_submission_files_fileId_files_id_fk` FOREIGN KEY (`fileId`) REFERENCES `files`(`id`)
);
CREATE TABLE IF NOT EXISTS "session_reports" (
	`id` text PRIMARY KEY,
	`issueId` text NOT NULL,
	`sessionId` text NOT NULL,
	`reporterSessionId` text NOT NULL,
	`turn` integer NOT NULL,
	`development` text,
	"verification" text NOT NULL,
	`verdict` text,
	`confirmItems` text,
	`conclusion` text NOT NULL,
	`title` text,
	`sessionTitle` text,
	`summaryPath` text,
	`status` text NOT NULL,
	`outcome` text,
	`followUp` text,
	`followUpAt` text,
	`createdAt` text NOT NULL,
	`appliedAt` text,
	CONSTRAINT `fk_session_reports_issueId_issues_id_fk` FOREIGN KEY (`issueId`) REFERENCES `issues`(`id`),
	CONSTRAINT `fk_session_reports_sessionId_sessions_id_fk` FOREIGN KEY (`sessionId`) REFERENCES `sessions`(`id`),
	CONSTRAINT `fk_session_reports_reporterSessionId_sessions_id_fk` FOREIGN KEY (`reporterSessionId`) REFERENCES `sessions`(`id`)
);
CREATE TABLE `appearance_settings` (
	`userId` text PRIMARY KEY,
	`settings` text NOT NULL,
	`updatedAt` text NOT NULL,
	CONSTRAINT `fk_appearance_settings_userId_users_id_fk` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE CASCADE
);
CREATE TABLE `issue_choices` (
	`userId` text PRIMARY KEY,
	`choices` text NOT NULL,
	`updatedAt` text NOT NULL,
	CONSTRAINT `fk_issue_choices_userId_users_id_fk` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE CASCADE
);
CREATE TABLE `issue_queue` (
	`issueId` text PRIMARY KEY,
	`projectId` text NOT NULL,
	`deviceId` text NOT NULL,
	`cwd` text NOT NULL,
	`kind` text NOT NULL,
	`payload` text NOT NULL,
	`userId` text NOT NULL,
	`createdAt` text NOT NULL,
	`failedAt` text,
	`failure` text,
	CONSTRAINT `fk_issue_queue_issueId_issues_id_fk` FOREIGN KEY (`issueId`) REFERENCES `issues`(`id`) ON DELETE CASCADE
);
CREATE TABLE `device_samples` (
	`deviceId` text NOT NULL,
	`at` text NOT NULL,
	`working` integer NOT NULL,
	`idle` integer NOT NULL,
	`unattributed` integer NOT NULL,
	`agentRssBytes` integer NOT NULL,
	`load1` real NOT NULL,
	`cpuCount` integer NOT NULL,
	`memUsedBytes` integer,
	`memTotalBytes` integer NOT NULL,
	CONSTRAINT `device_samples_pk` PRIMARY KEY(`deviceId`, `at`),
	CONSTRAINT `fk_device_samples_deviceId_devices_id_fk` FOREIGN KEY (`deviceId`) REFERENCES `devices`(`id`) ON DELETE CASCADE
);
CREATE TABLE `cli_clients` (
	`id` text PRIMARY KEY,
	`userId` text,
	`name` text NOT NULL,
	`permission` text,
	`tokenHash` text UNIQUE,
	`deviceCodeHash` text UNIQUE,
	`userCode` text,
	`userCodeHash` text UNIQUE,
	`requestedAt` text NOT NULL,
	`expiresAt` text NOT NULL,
	`approvedAt` text,
	`deniedAt` text,
	`lastUsedAt` text,
	CONSTRAINT `fk_cli_clients_userId_users_id_fk` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE CASCADE
);
CREATE TABLE `crd_assignments` (
	`coordinator_id` text NOT NULL,
	`task` integer NOT NULL,
	`worker` text NOT NULL,
	`entry` integer NOT NULL,
	`at` text NOT NULL,
	CONSTRAINT `crd_assignments_pk` PRIMARY KEY(`coordinator_id`, `task`, `worker`, `entry`)
);
CREATE TABLE `crd_batch_attempts` (
	`coordinator_id` text NOT NULL,
	`batch` integer NOT NULL,
	`n` integer NOT NULL,
	`router_session` integer,
	`text` text NOT NULL,
	`via` text NOT NULL,
	`started_at` text NOT NULL,
	`ended_at` text,
	`outcome` text,
	`saw_turn_end` integer DEFAULT false NOT NULL,
	`reason` text,
	`error` text, `input_id` text,
	CONSTRAINT `crd_batch_attempts_pk` PRIMARY KEY(`coordinator_id`, `batch`, `n`)
);
CREATE TABLE `crd_batches` (
	`coordinator_id` text NOT NULL,
	`n` integer NOT NULL,
	`created_at` text NOT NULL,
	`state` text NOT NULL,
	`through_entry` integer NOT NULL,
	`text` text NOT NULL, `auto_retries` integer DEFAULT 0 NOT NULL,
	CONSTRAINT `crd_batches_pk` PRIMARY KEY(`coordinator_id`, `n`)
);
CREATE TABLE `crd_coordinators` (
	`id` text PRIMARY KEY,
	`host_tag` text NOT NULL,
	`created_by` text NOT NULL,
	`device_id` text NOT NULL,
	`cwd` text NOT NULL,
	`status` text NOT NULL,
	`title` text,
	`title_set_by` text,
	`router_mode` text NOT NULL,
	`features` text NOT NULL,
	`defaults` text NOT NULL,
	`goal` text,
	`summary` text,
	`next` text,
	`status_updated_at` text,
	`router_state` text NOT NULL,
	`router_reason` text,
	`router_state_since` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
, `ended_at` text, `router_switch` integer DEFAULT false NOT NULL, `quiet_count` integer DEFAULT 0 NOT NULL, `quiet_next_at` text, `quiet_entry` integer, `reopened_at` text, `settled_reply` text);
CREATE TABLE `crd_decisions` (
	`coordinator_id` text NOT NULL,
	`n` integer NOT NULL,
	`chose` text NOT NULL,
	`why` text NOT NULL,
	`by` text NOT NULL,
	`links` text NOT NULL,
	`created_entry` integer NOT NULL,
	`created_at` text NOT NULL,
	CONSTRAINT `crd_decisions_pk` PRIMARY KEY(`coordinator_id`, `n`)
);
CREATE TABLE `crd_entries` (
	`coordinator_id` text NOT NULL,
	`seq` integer NOT NULL,
	`at` text NOT NULL,
	`kind` text NOT NULL,
	`from` text NOT NULL,
	`to` text,
	`expects` text,
	`links` text NOT NULL,
	`content` text NOT NULL,
	`in_batch` integer,
	`by_batch` integer,
	`by_attempt` integer,
	`input_session` text,
	`session_id` text,
	`turn` integer,
	`rejected` integer DEFAULT false NOT NULL,
	`source` text, `held` text, `held_detail` text, `files_checked_at` text, `input_id` text,
	CONSTRAINT `crd_entries_pk` PRIMARY KEY(`coordinator_id`, `seq`)
);
CREATE TABLE `crd_flags` (
	`coordinator_id` text NOT NULL,
	`n` integer NOT NULL,
	`title` text NOT NULL,
	`impact` text NOT NULL,
	`blocking` integer NOT NULL,
	`blocking_since` text,
	`state` text,
	`status` text NOT NULL,
	`status_since` text NOT NULL,
	`links` text NOT NULL,
	`created_entry` integer NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	CONSTRAINT `crd_flags_pk` PRIMARY KEY(`coordinator_id`, `n`)
);
CREATE TABLE `crd_router_sessions` (
	`coordinator_id` text NOT NULL,
	`n` integer NOT NULL,
	`session_id` text NOT NULL,
	`mode` text NOT NULL,
	`started_at` text NOT NULL,
	`ended_at` text, `items_cursor` integer, `last_turn` integer,
	CONSTRAINT `crd_router_sessions_pk` PRIMARY KEY(`coordinator_id`, `n`)
);
CREATE TABLE `crd_tasks` (
	`coordinator_id` text NOT NULL,
	`n` integer NOT NULL,
	`title` text NOT NULL,
	`content` text NOT NULL,
	`parent` integer,
	`depends_on` text NOT NULL,
	`status` text NOT NULL,
	`status_since` text NOT NULL,
	`created_by` text NOT NULL,
	`created_entry` integer NOT NULL,
	`approval_entry` integer,
	`dropped_reason` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	CONSTRAINT `crd_tasks_pk` PRIMARY KEY(`coordinator_id`, `n`)
);
CREATE TABLE `crd_worker_sessions` (
	`coordinator_id` text NOT NULL,
	`name` text NOT NULL,
	`n` integer NOT NULL,
	`session_id` text NOT NULL,
	`started_at` text NOT NULL,
	`ended_at` text, `ended_reason` text, `death_counted` integer DEFAULT false NOT NULL, `turns_seen` integer DEFAULT 0 NOT NULL, `failed_run` integer DEFAULT 0 NOT NULL, `settling_refused` text DEFAULT '[]' NOT NULL,
	CONSTRAINT `crd_worker_sessions_pk` PRIMARY KEY(`coordinator_id`, `name`, `n`)
);
CREATE TABLE `crd_workers` (
	`coordinator_id` text NOT NULL,
	`name` text NOT NULL,
	`role` text,
	`cwd` text NOT NULL,
	`agent` text NOT NULL,
	`model` text,
	`effort` text,
	`can_write_tasks` integer NOT NULL,
	`status` text NOT NULL,
	`created_at` text NOT NULL,
	`archived_at` text, `provider` text, `switch_requested` integer DEFAULT false NOT NULL, `fail_streak` integer DEFAULT 0 NOT NULL, `stall_key` text, `stall_count` integer DEFAULT 0 NOT NULL, `stall_next_at` text, `idle_reminded_for` text, `tasks_after` integer,
	CONSTRAINT `crd_workers_pk` PRIMARY KEY(`coordinator_id`, `name`)
);
CREATE TABLE `crd_task_notes` (
	`coordinator_id` text NOT NULL,
	`task` integer NOT NULL,
	`n` integer NOT NULL,
	`author` text,
	`text` text NOT NULL,
	`at` text NOT NULL,
	CONSTRAINT `crd_task_notes_pk` PRIMARY KEY(`coordinator_id`, `task`, `n`)
);
CREATE TABLE `crd_notices` (
	`coordinator_id` text NOT NULL,
	`id` integer NOT NULL,
	`event` text NOT NULL,
	`ref` text NOT NULL,
	`occurrence` integer NOT NULL,
	`payload` text NOT NULL,
	`created_at` text NOT NULL,
	CONSTRAINT `crd_notices_pk` PRIMARY KEY(`coordinator_id`, `id`)
);
CREATE TABLE `crd_questions` (
	`coordinator_id` text NOT NULL,
	`n` integer NOT NULL,
	`question` text NOT NULL,
	`impact` text NOT NULL,
	`options` text NOT NULL,
	`recommend` text NOT NULL,
	`for_worker` text,
	`links` text NOT NULL,
	`asked_entry` integer NOT NULL,
	`status` text NOT NULL,
	`status_since` text NOT NULL,
	`answer` text,
	`answered_by` text,
	`cancelled_by` text,
	`cancel_reason` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	CONSTRAINT `crd_questions_pk` PRIMARY KEY(`coordinator_id`, `n`)
);
CREATE TABLE `claude_api_credentials` (
	`userId` text PRIMARY KEY,
	`apiKeyEncrypted` text NOT NULL,
	`keyPreview` text NOT NULL,
	`balanceLowAt` text,
	`balanceHealthyAt` text,
	`createdAt` text NOT NULL,
	`updatedAt` text NOT NULL,
	CONSTRAINT `fk_claude_api_credentials_userId_users_id_fk` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE CASCADE
);
CREATE TABLE `coordinator_files` (
	`id` text PRIMARY KEY,
	`coordinatorId` text NOT NULL,
	`name` text NOT NULL,
	`mime` text NOT NULL,
	`size` integer NOT NULL,
	`sha256` text NOT NULL,
	`width` integer,
	`height` integer,
	`bytes` blob NOT NULL,
	`createdAt` text NOT NULL
);
CREATE TABLE `crd_artifacts` (
	`coordinator_id` text NOT NULL,
	`n` integer NOT NULL,
	`worker` text NOT NULL,
	`session_id` text NOT NULL,
	`turn` integer,
	`entry` integer NOT NULL,
	`title` text NOT NULL,
	`path` text NOT NULL,
	`name` text NOT NULL,
	`mime` text NOT NULL,
	`size` integer NOT NULL,
	`sha256` text NOT NULL,
	`file_id` text NOT NULL,
	`created_at` text NOT NULL,
	CONSTRAINT `crd_artifacts_pk` PRIMARY KEY(`coordinator_id`, `n`)
);
CREATE TABLE `crd_attachments` (
	`coordinator_id` text NOT NULL,
	`entry` integer NOT NULL,
	`file_id` text NOT NULL,
	`position` integer NOT NULL,
	`name` text NOT NULL,
	`mime` text NOT NULL,
	`size` integer NOT NULL,
	`sha256` text NOT NULL,
	`width` integer,
	`height` integer,
	`path` text,
	`delivered_at` text,
	CONSTRAINT `crd_attachments_pk` PRIMARY KEY(`coordinator_id`, `entry`, `file_id`)
);
CREATE TABLE `crd_reply_files` (
	`coordinator_id` text NOT NULL,
	`n` integer NOT NULL,
	`entry` integer NOT NULL,
	`path` text NOT NULL,
	`artifact` integer,
	CONSTRAINT `crd_reply_files_pk` PRIMARY KEY(`coordinator_id`, `n`)
);
CREATE TABLE `as_commands` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`session_id` text NOT NULL,
	`device_id` text NOT NULL,
	`kind` text NOT NULL,
	`key` text NOT NULL,
	`payload` text NOT NULL,
	`state` text NOT NULL,
	`error` text,
	`created_at` text NOT NULL,
	`sent_at` text,
	`confirmed` integer DEFAULT false NOT NULL
);
CREATE TABLE `as_device_stores` (
	`device_id` text PRIMARY KEY,
	`store_id` text NOT NULL
);
CREATE TABLE `as_replica_items` (
	`id` integer NOT NULL,
	`session_id` text NOT NULL,
	`seq` integer,
	`ord` integer,
	`kind` text NOT NULL,
	`tool_use_id` text,
	`request_id` text,
	`data` text NOT NULL,
	`detail` text,
	`delivery` text,
	`input_uuid` text,
	`sent_at` text,
	`in_history_at` text,
	`turn` integer,
	`turn_inferred` integer DEFAULT false NOT NULL,
	`turn_unknown` integer DEFAULT false NOT NULL,
	`origin` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	CONSTRAINT `as_replica_items_pk` PRIMARY KEY(`session_id`, `id`)
);
CREATE TABLE `as_replica_outbox` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`session_id` text NOT NULL,
	`owner` text NOT NULL,
	`kind` text NOT NULL,
	`payload` text NOT NULL,
	`dedupe_key` text NOT NULL,
	`state` text NOT NULL,
	`hold_until` text,
	`created_at` text NOT NULL
);
CREATE TABLE `as_replica_sessions` (
	`id` text PRIMARY KEY,
	`owner` text NOT NULL,
	`device_id` text NOT NULL,
	`cwd` text NOT NULL,
	`agent` text NOT NULL,
	`provider` text,
	`auth_source` text,
	`claude_credential_user_id` text,
	`claude_credential_version` text,
	`model` text,
	`effort` text,
	`launch` text NOT NULL,
	`observe_git` integer NOT NULL,
	`agent_session_id` text,
	`transcript_path` text,
	`status` text NOT NULL,
	`end_reason` text,
	`error` text,
	`ended_at` text,
	`dead` integer DEFAULT false NOT NULL,
	`run_seq` integer DEFAULT 0 NOT NULL,
	`start_sent_at` text,
	`started_at` text,
	`turn_active` integer DEFAULT false NOT NULL,
	`turn_started_at` text,
	`turn_ended_at` text,
	`turn_count` integer DEFAULT 0 NOT NULL,
	`turn_reply` text,
	`interrupt_pending` integer DEFAULT false NOT NULL,
	`interrupt_turn` integer,
	`interrupt_after` integer,
	`interrupt_seq` integer DEFAULT 0 NOT NULL,
	`stop_requested` integer DEFAULT false NOT NULL,
	`stop_after` integer,
	`pending_declines` text DEFAULT '[]' NOT NULL,
	`background_tasks` integer DEFAULT 0 NOT NULL,
	`busy_seq` integer DEFAULT 0 NOT NULL,
	`busy_since` text,
	`quiet_since` text,
	`settle_due_at` text,
	`settle_cause` text,
	`last_end` text,
	`last_output_at` text,
	`activity` text,
	`activity_since` text,
	`context_usage` text,
	`rate_limit` text,
	`git_base` text,
	`last_seq` integer DEFAULT 0 NOT NULL,
	`auto_input` text,
	`recovering` text,
	`start_kind` text DEFAULT 'first' NOT NULL,
	`recover` text,
	`resumed_at` text,
	`recovery_failed` text,
	`usage` text,
	`offline` text,
	`wait_seq` integer DEFAULT 0 NOT NULL,
	`release` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
, `policy` text DEFAULT '{"afterHalt":"resume","tasks":null}' NOT NULL, `compacting` text, `background_wait_since` text, `background_stop` text, `observed_model` text);
CREATE TABLE `as_replica_sync` (
	`session_id` text PRIMARY KEY,
	`device_id` text NOT NULL,
	`provider` text,
	`credential_user_id` text,
	`lost` integer DEFAULT false NOT NULL,
	`dead` integer DEFAULT false NOT NULL,
	`origin` text NOT NULL,
	`replica_seq` integer DEFAULT 0 NOT NULL,
	`partial_seq` integer,
	`event_id` integer DEFAULT 0 NOT NULL,
	`offline` text,
	`wait_seq` integer DEFAULT 0 NOT NULL
, `policy` text);
CREATE TABLE `removed_plan_requests` (
	`sessionId` text NOT NULL,
	`requestId` text NOT NULL,
	`removedAt` text NOT NULL,
	CONSTRAINT `removed_plan_requests_pk` PRIMARY KEY(`sessionId`, `requestId`)
);
CREATE TABLE IF NOT EXISTS "issue_activities" (
	`id` text PRIMARY KEY,
	`issueId` text NOT NULL,
	`kind` text NOT NULL,
	`sessionId` text,
	`sessionItemId` integer,
	`data` text NOT NULL,
	`attentionSince` text,
	`attentionUntil` text,
	`attentionOutcome` text,
	`createdAt` text NOT NULL,
	`updatedAt` text NOT NULL,
	CONSTRAINT `fk_issue_activities_issueId_issues_id_fk` FOREIGN KEY (`issueId`) REFERENCES `issues`(`id`),
	CONSTRAINT `fk_issue_activities_sessionId_sessions_id_fk` FOREIGN KEY (`sessionId`) REFERENCES `sessions`(`id`)
);
CREATE TABLE IF NOT EXISTS "session_items" (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`sessionId` text NOT NULL,
	`seq` integer,
	`kind` text NOT NULL,
	`toolUseId` text,
	`requestId` text,
	`data` text NOT NULL,
	`detail` text,
	`issueItemVersionId` text,
	`createdAt` text NOT NULL,
	`updatedAt` text NOT NULL,
	CONSTRAINT `fk_session_items_sessionId_sessions_id_fk` FOREIGN KEY (`sessionId`) REFERENCES `sessions`(`id`) ON DELETE CASCADE
);
CREATE TABLE `crd_reminders` (
	`coordinator_id` text NOT NULL,
	`n` integer NOT NULL,
	`due_at` text NOT NULL,
	`text` text NOT NULL,
	`status` text NOT NULL,
	`created_at` text NOT NULL,
	`settled_at` text,
	CONSTRAINT `crd_reminders_pk` PRIMARY KEY(`coordinator_id`, `n`)
);
CREATE TABLE `crd_read_marks` (
	`coordinator_id` text NOT NULL,
	`user` text NOT NULL,
	`seq` integer NOT NULL,
	`updated_at` text NOT NULL,
	CONSTRAINT `crd_read_marks_pk` PRIMARY KEY(`coordinator_id`, `user`)
);
INSERT INTO sqlite_sequence VALUES('session_items',0);
CREATE UNIQUE INDEX `projects_device_path` ON `projects` (`deviceId`,`path`);
CREATE UNIQUE INDEX `issue_item_versions_number` ON `issue_item_versions` (`issueItemId`,`version`);
CREATE INDEX `issue_item_versions_request` ON `issue_item_versions` (`sessionId`,`requestId`);
CREATE INDEX `issue_items_issue` ON `issue_items` (`issueId`,`createdAt`);
CREATE INDEX categories_project_position ON categories (projectId, position);
CREATE UNIQUE INDEX `session_templates_title` ON `session_templates` (`userId`,`title`);
CREATE INDEX `sessions_issue` ON `sessions` (`issueId`,`createdAt`);
CREATE INDEX issues_project ON issues (projectId, createdAt);
CREATE UNIQUE INDEX issues_project_number ON issues (projectId, number);
CREATE INDEX `files_issue` ON `files` (`issueId`);
CREATE UNIQUE INDEX `issue_item_versions_file` ON `issue_item_versions` (`fileId`) WHERE "issue_item_versions"."fileId" IS NOT NULL;
CREATE UNIQUE INDEX `submission_files_file` ON `submission_files` (`fileId`);
CREATE UNIQUE INDEX `submissions_number` ON `submissions` (`issueId`,`kind`,`number`);
CREATE INDEX `submissions_report` ON `submissions` (`reportId`);
CREATE INDEX `session_reports_reporter` ON `session_reports` (`reporterSessionId`,`status`);
CREATE INDEX `session_reports_subject` ON `session_reports` (`sessionId`,`turn`);
CREATE UNIQUE INDEX `issue_items_name` ON `issue_items` (`issueId`,`type`,`name`);
CREATE INDEX `issue_queue_place` ON `issue_queue` (`deviceId`,`cwd`,`createdAt`);
CREATE INDEX `submissions_session` ON `submissions` (`sessionId`);
CREATE INDEX `attachment_uploads_owner_size` ON `attachment_uploads` (`ownerId`,`size`);
CREATE INDEX `crd_batch_attempts_open` ON `crd_batch_attempts` (`coordinator_id`,`ended_at`);
CREATE INDEX `crd_coordinators_status` ON `crd_coordinators` (`status`,`router_state`);
CREATE INDEX `crd_entries_batch` ON `crd_entries` (`coordinator_id`,`in_batch`);
CREATE INDEX `crd_entries_by_batch` ON `crd_entries` (`coordinator_id`,`by_batch`);
CREATE UNIQUE INDEX `crd_router_sessions_session` ON `crd_router_sessions` (`session_id`);
CREATE UNIQUE INDEX `crd_worker_sessions_session` ON `crd_worker_sessions` (`session_id`);
CREATE UNIQUE INDEX `crd_notices_occurrence` ON `crd_notices` (`coordinator_id`,`event`,`ref`,`occurrence`);
CREATE INDEX `crd_questions_worker` ON `crd_questions` (`coordinator_id`,`for_worker`,`status`,`created_at`);
CREATE INDEX `coordinator_files_coordinator` ON `coordinator_files` (`coordinatorId`);
CREATE INDEX `crd_artifacts_path` ON `crd_artifacts` (`coordinator_id`,`path`);
CREATE UNIQUE INDEX `crd_reply_files_entry_path` ON `crd_reply_files` (`coordinator_id`,`entry`,`path`);
CREATE INDEX `crd_entries_input` ON `crd_entries` (`input_session`,`input_id`);
CREATE UNIQUE INDEX `as_commands_key` ON `as_commands` (`session_id`,`key`);
CREATE INDEX `as_commands_open` ON `as_commands` (`state`,`session_id`,`id`);
CREATE INDEX `as_replica_items_turn` ON `as_replica_items` (`session_id`,`turn`);
CREATE UNIQUE INDEX `as_replica_items_input_uuid` ON `as_replica_items` (`session_id`,`input_uuid`);
CREATE UNIQUE INDEX `as_replica_items_ord` ON `as_replica_items` (`session_id`,`ord`);
CREATE UNIQUE INDEX `as_replica_outbox_dedupe` ON `as_replica_outbox` (`session_id`,`kind`,`dedupe_key`);
CREATE INDEX `as_replica_outbox_open` ON `as_replica_outbox` (`state`,`session_id`,`id`);
CREATE INDEX `as_replica_sessions_owner` ON `as_replica_sessions` (`owner`);
CREATE INDEX `as_replica_sessions_device` ON `as_replica_sessions` (`device_id`,`status`);
CREATE INDEX `as_replica_sync_device` ON `as_replica_sync` (`device_id`);
CREATE INDEX `as_replica_items_request` ON `as_replica_items` (`session_id`,`request_id`);
CREATE INDEX `as_replica_items_tool_use` ON `as_replica_items` (`session_id`,`tool_use_id`);
CREATE INDEX `issue_activities_issue` ON `issue_activities` (`issueId`,`createdAt`);
CREATE INDEX `session_items_session` ON `session_items` (`sessionId`,`id`);
CREATE INDEX `session_items_tool_use` ON `session_items` (`sessionId`,`toolUseId`);
CREATE INDEX `session_items_request` ON `session_items` (`sessionId`,`requestId`);
CREATE INDEX `session_items_continuation` ON `session_items` (`sessionId`,`id`) WHERE "session_items"."kind" IN ('user_message', 'session_started', 'session_interrupted', 'session_ended');
CREATE INDEX `crd_reminders_due` ON `crd_reminders` (`coordinator_id`,`status`,`due_at`);
COMMIT;

-- Synthetic rows. Fixed comparison time 2026-12-13T03:00:00.000Z.
PRAGMA foreign_keys=ON;
BEGIN;
INSERT INTO devices (id,name,version,os,arch,createdAt)
VALUES ('mac','Mac','1','darwin','arm64','2026-11-01T00:00:00.000Z');
INSERT INTO projects (id,deviceId,name,path,currentBranch,createdAt,lastIssueNumber) VALUES
  ('b','mac','Beta','/beta','main','2026-11-01T00:00:00.000Z',2),
  ('a','mac','Alpha','/alpha','main','2026-11-02T00:00:00.000Z',26);

WITH columns(position,type,name) AS (VALUES
  (0,'backlog','Backlog'),(1,'todo','Next'),(2,'in_progress','In Progress'),
  (3,'in_review','In Review'),(4,'to_merge','To Merge'),(5,'done','Done'))
INSERT INTO categories (id,projectId,name,type,description,position,createdAt,updatedAt)
SELECT p.id || '_' || c.type,p.id,c.name,c.type,'',c.position,p.createdAt,p.createdAt
FROM projects p CROSS JOIN columns c;

-- One row per attention reason, plus the reserved status, two drafts, two queue positions,
-- an active holder, a shelved issue, and both sides of the inclusive 14-day cutoff.
WITH examples(n,status,reason,category) AS (VALUES
  (1,'running','question','in_progress'),
  (2,'running','plan','in_progress'),
  (3,'error','error','in_progress'),
  (4,'usage_limited','usage_limit','in_progress'),
  (5,'running','turn_end','in_progress'),
  (6,'running','interrupted','in_progress'),
  (7,'running','resume_needed','in_progress'),
  (8,'running','reopened','in_progress'),
  (9,'pending_acceptance','verification_passed','in_review'),
  (10,'running','verification_failed','in_progress'),
  (11,'running','verification_missing','in_progress'),
  (12,'running','review_missing','in_progress'),
  (13,'pending_acceptance','verification_needs_user','in_review'),
  (14,'running','development_done','in_progress'),
  (15,'pending_merge','merge_ready','to_merge'),
  (16,'pending_merge','merge_incomplete','to_merge'),
  (17,'pending_merge','merge_verification_failed','to_merge'),
  (18,'pending_merge','merge_needs_user','to_merge'),
  (19,'error','queue_failed','in_progress'),
  (20,'needs_attention',NULL,'in_progress'),
  (21,'draft',NULL,'backlog'),
  (22,'draft',NULL,'todo'),
  (23,'waiting',NULL,'in_progress'),
  (24,'waiting',NULL,'to_merge'),
  (25,'running',NULL,'in_progress'),
  (26,'running',NULL,'in_progress'))
INSERT INTO issues (id,projectId,number,taskBranch,title,description,categoryId,status,planMode,workspace,
  createdAt,updatedAt,attentionReason,attentionSince,toMergeAt)
SELECT 'i'||n,'a',n,'task/'||n,'Task '||n,'Description','a_'||category,status,n=2,
  iif(category='to_merge','worktree','main'),
  printf('2026-12-10T01:%02d:00.000Z',n),printf('2026-12-12T02:%02d:00.000Z',30-n),
  reason,iif(reason IS NULL,NULL,'2026-12-12T02:00:00.000Z'),
  iif(category='to_merge','2026-12-11T03:00:00.000Z',NULL)
FROM examples;

INSERT INTO issues (id,projectId,number,taskBranch,title,description,categoryId,status,planMode,workspace,createdAt,updatedAt,endedAt) VALUES
  ('done','b',1,'task/1','At cutoff','','b_done','done',0,'main','2026-11-03T00:00:00.000Z','2026-11-29T03:00:00.000Z','2026-11-29T03:00:00.000Z'),
  ('old','b',2,'task/2','Outside cutoff','','b_done','cancelled',0,'main','2026-11-04T00:00:00.000Z','2026-11-29T02:59:59.999Z','2026-11-29T02:59:59.999Z');
UPDATE issues SET errorText='  launch failed  ' WHERE id='i3';
UPDATE issues SET attentionNote='session_lost' WHERE id='i7';
UPDATE issues SET mainReleasedAt='2026-12-12T01:30:00.000Z' WHERE id='i9';
UPDATE issues SET mainReclaimedAt='2026-12-12T01:45:00.000Z' WHERE id='i25';
UPDATE issues SET shelvedReason='turn_end',shelvedAt='2026-12-12T02:00:00.000Z' WHERE id='i26';
INSERT INTO issue_dependencies VALUES ('i22','i2'),('i22','i15');

INSERT INTO issue_worktrees (issueId,deviceId,path,branch,target,baseCommit,createdAt,updatedAt)
SELECT id,'mac','/trees/'||id,taskBranch,'main','abc123',createdAt,updatedAt FROM issues WHERE workspace='worktree';
INSERT INTO issue_queue (issueId,projectId,deviceId,cwd,kind,payload,userId,createdAt,failedAt,failure) VALUES
  ('i19','a','mac','/alpha','start','{"kind":"start","restoreCategoryId":"a_backlog"}','user','2026-12-11T23:00:00.000Z','2026-12-12T02:00:00.000Z','{"code":"master_dirty","message":"Uncommitted edits"}'),
  ('i23','a','mac','/alpha','start','{"kind":"start","restoreCategoryId":"a_todo"}','user','2026-12-12T01:50:00.000Z',NULL,NULL),
  ('i24','a','mac','/alpha','merge','{"kind":"merge","selection":null,"auto":true}','user','2026-12-12T01:50:00.000Z',NULL,NULL);

-- Real device projections for the pending requests and the working session. Keep a read-only
-- legacy session too. Project activity must take the replica's later updated_at into account.
INSERT INTO sessions (id,issueId,deviceId,role,cwd,prompt,planMode,name,source,status,writesCode,createdAt,startedAt,updatedAt)
SELECT 's'||number,id,'mac','coding',coalesce(w.path,'/alpha'),'Start',planMode,'Initial','start','running',
  number IN (9,25),'2026-12-11T00:00:00.000Z','2026-12-11T00:00:00.000Z','2026-12-12T01:00:00.000Z'
FROM issues LEFT JOIN issue_worktrees w ON w.issueId=issues.id
WHERE projectId='a' AND number NOT IN (19,20,21,22,23);
INSERT INTO as_replica_sync (session_id,device_id,origin)
SELECT id,deviceId,'device' FROM sessions WHERE id <> 's8';
INSERT INTO as_replica_sessions (id,owner,device_id,cwd,agent,model,launch,observe_git,status,turn_active,started_at,created_at,updated_at)
SELECT id,'issue',deviceId,cwd,agent,model,'{}',0,status,id IN ('s1','s2','s25'),startedAt,createdAt,
  iif(id='s25','2026-12-13T01:00:00.000Z',updatedAt)
FROM sessions WHERE id <> 's8';
WITH requests(session,request,data) AS (VALUES
  ('s1','ask','{"kind":"request","requestId":"ask","state":"pending","request":{"kind":"question","questions":[{"id":"q","question":"Continue?","isBlocking":true,"options":[]}]}}'),
  ('s2','plan','{"kind":"request","requestId":"plan","state":"pending","request":{"kind":"plan","native":true,"plan":"# Review me"}}'))
INSERT INTO as_replica_items (session_id,id,kind,request_id,data,created_at,updated_at)
SELECT session,1,'request',request,data,'2026-12-12T02:00:00.000Z','2026-12-12T02:00:00.000Z' FROM requests;

-- The attachment ids sort opposite to insertion order.
WITH docs(id,name) AS (VALUES ('z','first.txt'),('a','second.txt'),('out','result.txt'))
INSERT INTO files (id,issueId,name,mime,size,sha256,bytes,createdAt)
SELECT id,'i2',name,'text/plain',1,'2d711642b726b04401627ca9fbac32f5c8530fb1903cc4db02258717921a4881',x'78','2026-12-11T01:00:00.000Z' FROM docs;
INSERT INTO issue_items (id,issueId,type,name,lastVersion,createdAt,updatedAt)
SELECT 'ii_'||id,issueId,iif(id='out','artifact','attachment'),name,1,createdAt,createdAt FROM files ORDER BY rowid;
INSERT INTO issue_item_versions (id,issueItemId,version,content,sessionId,annotations,fileId,createdAt,updatedAt)
SELECT 'v_'||id,'ii_'||id,1,'',iif(id='out','s2',NULL),'[]',id,createdAt,createdAt FROM files;
INSERT INTO issue_items (id,issueId,type,lastVersion,createdAt,updatedAt)
VALUES ('ii_plan','i2','plan',1,'2026-12-12T02:00:00.000Z','2026-12-12T02:00:00.000Z');
INSERT INTO issue_item_versions (id,issueItemId,version,content,sessionId,requestId,annotations,createdAt,updatedAt)
VALUES ('v_plan','ii_plan',1,'# Review me','s2','plan','[]','2026-12-12T02:00:00.000Z','2026-12-12T02:00:00.000Z');

INSERT INTO issue_activities (id,issueId,kind,data,createdAt,updatedAt)
SELECT 'create_'||id,id,'created',json_object('title',title,'description',description,'extraRequirements',extraRequirements),createdAt,createdAt FROM issues;

-- Both kinds of edit and all three variants of accepted. Equal timestamps deliberately put
-- execution before core in rowid order, opposite to id order (dequeued/accepted, shelved/comment).
WITH events(id,issueId,kind,sessionId,sessionItemId,data) AS (VALUES
  ('edit_title','i22','edited',NULL,NULL,'{"changes":[{"field":"title","before":"Old","after":"Task 22"}]}'),
  ('edit_run','i22','edited',NULL,NULL,'{"changes":[{"field":"planMode","before":true,"after":false}]}'),
  ('new_issue','i1','issue_created',NULL,NULL,'{"issueId":"i22","issueNumber":22,"title":"Task 22","sessionId":"s1","sessionName":"Initial"}'),
  ('begin','i1','session_started','s1',NULL,'{"name":"Initial","trigger":"start","agent":"claude","model":null,"effort":null}'),
  ('ask','i1','question','s1',1,'{"requestId":"ask","count":1}'),
  ('plan','i2','plan_version','s2',1,'{"versionId":"v_plan","itemId":"ii_plan","version":1,"title":"Review me"}'),
  ('execute','i5','plan_executed','s5',NULL,'{"versionId":"v_old","itemId":"ii_old","version":1,"agent":"claude","model":null,"effort":null}'),
  ('delete','i5','plan_deleted',NULL,NULL,'{"itemId":"ii_earlier","versions":2}'),
  ('delete_version','i5','plan_version_deleted',NULL,NULL,'{"itemId":"ii_old","versionId":"v_second","version":2}'),
  ('reply','i26','agent_reply','s26',NULL,'{"excerpt":"Done","length":4}'),
  ('input','i6','user_message','s6',NULL,'{"excerpt":"Go","length":2}'),
  ('stop','i6','interrupt','s6',NULL,'{}'),
  ('fault','i3','error','s3',NULL,'{"text":"  launch failed  "}'),
  ('lost','i7','session_interrupted','s7',NULL,'{"notResumed":"session_lost"}'),
  ('to_merge','i15','accepted',NULL,NULL,'{"stage":"to_merge"}'),
  ('merged','i8','accepted',NULL,NULL,'{"stage":"merged"}'),
  ('again','i8','reopened',NULL,NULL,'{}'),
  ('z_shelf','i26','shelved',NULL,NULL,'{"reason":"turn_end"}'),
  ('a_comment','i26','comment',NULL,NULL,'{"text":"Later","author":{"type":"user"},"action":{"activityId":"z_shelf","kind":"shelved"}}'),
  ('limit','i4','usage_limit','s4',NULL,'{"text":"Limit","resetsAt":null,"window":null,"continueAt":null,"manualReason":"reset_unknown"}'),
  ('continued','i5','usage_limit_continued','s5',NULL,'{"by":"manual","resumed":false}'),
  ('auto_cancelled','i5','usage_limit_auto_cancelled','s5',NULL,'{}'),
  ('verify','i9','verification_requested','s9',NULL,'{}'),
  ('verify_plan','i9','verification_plan_uploaded','s9',NULL,'{}'),
  ('verdict','i9','verification_submitted','s9',NULL,'{"number":1,"verdict":"pass"}'),
  ('review','i12','review_requested','s12',NULL,'{}'),
  ('report','i12','review_submitted','s12',NULL,'{"number":1}'),
  ('artifact','i2','artifacts_submitted','s2',NULL,'{"submissionId":"sub","title":"Output","count":1}'),
  ('removed','i2','artifacts_deleted',NULL,NULL,'{"submissionId":"previous","title":"Obsolete","count":2}'),
  ('queue','i23','queued',NULL,NULL,'{"kind":"start"}'),
  ('failed','i19','dequeued',NULL,NULL,'{"kind":"start","outcome":"failed","code":"master_dirty","message":"Uncommitted edits"}'),
  ('release','i9','main_released',NULL,NULL,'{"by":"verification"}'),
  ('reclaim','i25','main_reclaimed','s25',NULL,'{}'),
  ('ff','i15','worktree_fast_forwarded',NULL,NULL,'{"target":"main","from":"abc","to":"def","commits":2}'))
INSERT INTO issue_activities (id,issueId,kind,sessionId,sessionItemId,data,createdAt,updatedAt)
SELECT *, '2026-12-12T02:00:00.000Z','2026-12-12T02:00:00.000Z' FROM events;
INSERT INTO issue_activities (id,issueId,kind,data,createdAt,updatedAt) VALUES
  ('z_dequeue','done','dequeued','{"kind":"start","outcome":"dropped"}','2026-11-29T03:00:00.000Z','2026-11-29T03:00:00.000Z'),
  ('a_accept','done','accepted','{"direct":true}','2026-11-29T03:00:00.000Z','2026-11-29T03:00:00.000Z'),
  ('cancel','old','cancelled','{}','2026-11-29T02:59:59.999Z','2026-11-29T02:59:59.999Z');

UPDATE issue_activities SET attentionSince=createdAt WHERE id IN ('ask','plan','again','fault','lost','limit','failed','verdict');
UPDATE issues SET attentionActivityId=(SELECT id FROM issue_activities WHERE issueId=issues.id AND attentionSince IS NOT NULL);
UPDATE issue_activities SET attentionSince='2026-12-12T01:00:00.000Z',attentionUntil=createdAt,
  attentionOutcome='shelved',updatedAt='2026-12-12T02:00:00.001Z' WHERE id='reply';
UPDATE issue_activities SET attentionSince=createdAt,attentionUntil='2026-12-12T02:00:01.000Z',
  attentionOutcome='handled',updatedAt='2026-12-12T02:00:01.001Z' WHERE id='input';
COMMIT;
