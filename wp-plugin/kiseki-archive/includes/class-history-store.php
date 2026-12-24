<?php
/**
 * Zero-SQL, flock-guarded atomic static JSON store for the Zemuria Continental Chronicle (大陆编年史),
 * with private master draft isolation, deterministic sortKey enforcement, optimistic version checks,
 * corrupt-file-resilient backup restore, semantic SSR HTML snapshot generation (for SEO),
 * and targeted cache invalidation.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

if ( ! class_exists( 'Kiseki_Relation_Conflict_Exception' ) ) {
	class Kiseki_Relation_Conflict_Exception extends RuntimeException {}
}

class Kiseki_History_Json_Store {

	private const OPTION_MANIFEST      = 'kiseki_history_manifest';
	private const OPTION_BACKUP_META   = 'kiseki_history_backup_meta';
	private const MAX_BACKUPS          = 30;
	private const MIN_SNAPSHOTS_KEEP   = 30;
	private const SNAPSHOT_MIN_AGE_SEC = 86400;

	public const VALID_EPOCHS     = array( 'pre_collapse', 'dark_age', 'septian' );
	public const VALID_SEASONS    = array( 'spring', 'summer', 'autumn', 'winter' );
	public const VALID_ERAS       = array( 'ancient', 'early_septian', 'post_orbal', 'modern_arcs' );
	public const VALID_REGIONS    = array( 'liberl', 'crossbell', 'erebonia', 'calvard', 'continental' );
	public const VALID_CATEGORIES = array( 'sept_terrion', 'war', 'politics', 'tech', 'society', 'story' );
	public const VALID_IMPORTANCE = array( 'milestone', 'major', 'detail' );

	private const EPOCH_CODES = array(
		'pre_collapse' => 0,
		'dark_age'     => 1,
		'septian'      => 2,
	);

	private const SEASON_SLOTS = array(
		'spring' => 7,
		'summer' => 13,
		'autumn' => 19,
		'winter' => 25,
	);

	private bool $lock_held      = false;
	private bool $seeding        = false;
	private bool $seed_attempted = false;

	public static function compute_sort_key( array $date ): int {
		$epoch      = isset( $date['epoch'] ) && isset( self::EPOCH_CODES[ $date['epoch'] ] ) ? (string) $date['epoch'] : 'septian';
		$epoch_code = self::EPOCH_CODES[ $epoch ];
		$year_val   = isset( $date['year'] ) && is_numeric( $date['year'] ) ? max( 0, min( 9999, (int) $date['year'] ) ) : 0;

		$month_slot = 0;
		$has_valid_month = isset( $date['month'] ) && is_numeric( $date['month'] ) && (int) $date['month'] >= 1 && (int) $date['month'] <= 12;
		if ( $has_valid_month ) {
			$month_slot = (int) $date['month'] * 2;
		} elseif ( ! empty( $date['season'] ) && isset( self::SEASON_SLOTS[ (string) $date['season'] ] ) ) {
			$month_slot = self::SEASON_SLOTS[ (string) $date['season'] ];
		}

		$day_src = ( isset( $date['sortDayHint'] ) && is_numeric( $date['sortDayHint'] ) )
			? (int) $date['sortDayHint']
			: ( ( isset( $date['day'] ) && is_numeric( $date['day'] ) ) ? (int) $date['day'] : 0 );
		$day_val = max( 0, min( 31, $day_src ) );
		$tie_val = isset( $date['tieBreaker'] ) && is_numeric( $date['tieBreaker'] ) ? max( 0, min( 999, (int) $date['tieBreaker'] ) ) : 0;

		return $epoch_code * 100000000000
			+ $year_val * 10000000
			+ $month_slot * 100000
			+ $day_val * 1000
			+ $tie_val;
	}

	public static function format_septian_date( array $date ): string {
		if ( ! empty( $date['displayOverride'] ) && is_string( $date['displayOverride'] ) && '' !== trim( $date['displayOverride'] ) ) {
			return trim( $date['displayOverride'] );
		}
		$approx = ! empty( $date['approx'] ) ? '约' : '';
		$epoch  = (string) ( $date['epoch'] ?? 'septian' );
		if ( 'pre_collapse' === $epoch ) {
			return $approx . '大崩坏以前';
		}
		if ( 'dark_age' === $epoch ) {
			return $approx . '七耀历以前';
		}
		$y   = isset( $date['year'] ) && is_numeric( $date['year'] ) ? (int) $date['year'] : 0;
		$out = $approx . 'S.' . $y . '年';
		if ( isset( $date['month'] ) && is_numeric( $date['month'] ) && (int) $date['month'] >= 1 && (int) $date['month'] <= 12 ) {
			$out .= (int) $date['month'] . '月';
			if ( isset( $date['day'] ) && is_numeric( $date['day'] ) && (int) $date['day'] >= 1 && (int) $date['day'] <= 31 ) {
				$out .= (int) $date['day'] . '日';
			}
		} elseif ( ! empty( $date['season'] ) ) {
			$smap = array(
				'spring' => '春',
				'summer' => '夏',
				'autumn' => '秋',
				'winter' => '冬',
			);
			$s    = (string) $date['season'];
			if ( isset( $smap[ $s ] ) ) {
				$out .= $smap[ $s ];
			}
		}

		if ( isset( $date['endYear'] ) && is_numeric( $date['endYear'] ) && (int) $date['endYear'] > $y ) {
			$out .= '~' . (int) $date['endYear'] . '年';
			if ( isset( $date['endMonth'] ) && is_numeric( $date['endMonth'] ) && (int) $date['endMonth'] >= 1 && (int) $date['endMonth'] <= 12 ) {
				$out .= (int) $date['endMonth'] . '月';
				if ( isset( $date['endDay'] ) && is_numeric( $date['endDay'] ) && (int) $date['endDay'] >= 1 && (int) $date['endDay'] <= 31 ) {
					$out .= (int) $date['endDay'] . '日';
				}
			}
		} elseif ( isset( $date['endMonth'] ) && is_numeric( $date['endMonth'] ) && (int) $date['endMonth'] >= 1 && (int) $date['endMonth'] <= 12 && (int) $date['endMonth'] !== (int) ( $date['month'] ?? 0 ) ) {
			$out .= '~' . (int) $date['endMonth'] . '月';
			if ( isset( $date['endDay'] ) && is_numeric( $date['endDay'] ) && (int) $date['endDay'] >= 1 && (int) $date['endDay'] <= 31 ) {
				$out .= (int) $date['endDay'] . '日';
			}
		} elseif ( isset( $date['endDay'] ) && is_numeric( $date['endDay'] ) && (int) $date['endDay'] >= 1 && (int) $date['endDay'] <= 31 && (int) $date['endDay'] !== (int) ( $date['day'] ?? 0 ) ) {
			$out .= '~' . (int) $date['endDay'] . '日';
		}

		if ( ! empty( $date['time'] ) && is_string( $date['time'] ) ) {
			$out .= ' ' . trim( $date['time'] );
		}
		return $out;
	}

	public function get_paths(): array {
		$uploads  = wp_upload_dir();
		$base_dir = trailingslashit( $uploads['basedir'] ) . 'kiseki-relations';
		$base_url = trailingslashit( $uploads['baseurl'] ) . 'kiseki-relations';

		return array(
			'dir'           => $base_dir,
			'url'           => $base_url,
			'backups_dir'   => $base_dir . '/history-backups',
			'master_file'   => $base_dir . '/history-backups/history.master.json',
			'lock_file'     => $base_dir . '/.history.lock',
			'latest_file'   => $base_dir . '/history.latest.json',
			'manifest_file' => $base_dir . '/history-manifest.json',
			'ssr_file'      => $base_dir . '/history.ssr.html',
			'seed_file'     => KISEKI_RELATION_PLUGIN_DIR . 'seed/history.seed.json',
		);
	}

	public function format_public_url( string $url ): string {
		if ( function_exists( 'w3tc_cdn_url' ) ) {
			$cdn_url = w3tc_cdn_url( $url );
			if ( is_string( $cdn_url ) && '' !== $cdn_url ) {
				$url = $cdn_url;
			}
		}
		return (string) apply_filters( 'kiseki_relation_cdn_url', $url );
	}

	public function ensure_initialized(): array {
		$paths = $this->get_paths();
		if ( ! is_dir( $paths['dir'] ) ) {
			wp_mkdir_p( $paths['dir'] );
		}
		if ( ! is_dir( $paths['backups_dir'] ) ) {
			wp_mkdir_p( $paths['backups_dir'] );
		}

		$root_index = $paths['dir'] . '/index.php';
		if ( ! file_exists( $root_index ) ) {
			@file_put_contents( $root_index, "<?php // Silence is golden.\n" );
		}
		$bk_index = $paths['backups_dir'] . '/index.php';
		if ( ! file_exists( $bk_index ) ) {
			@file_put_contents( $bk_index, "<?php // Silence is golden.\n" );
		}
		$bk_htaccess = $paths['backups_dir'] . '/.htaccess';
		if ( ! file_exists( $bk_htaccess ) ) {
			@file_put_contents(
				$bk_htaccess,
				"<IfModule mod_authz_core.c>\n\tRequire all denied\n</IfModule>\n<IfModule !mod_authz_core.c>\n\tDeny from all\n</IfModule>\n"
			);
		}

		$has_store = file_exists( $paths['master_file'] ) || file_exists( $paths['latest_file'] );
		if ( ! $this->seed_attempted && ! $has_store && file_exists( $paths['seed_file'] ) ) {
			$this->seeding        = true;
			$this->seed_attempted = true;
			try {
				if ( $this->lock_held ) {
					$this->seed_from_bundle_unlocked( $paths );
				} else {
					$lock_fp = @fopen( $paths['lock_file'], 'c+' );
					if ( ! $lock_fp ) {
						throw new RuntimeException( '无法打开编年史初始化文件锁 (.history.lock)，请检查 uploads 目录写权限。' );
					}
					if ( ! flock( $lock_fp, LOCK_EX ) ) {
						fclose( $lock_fp );
						throw new RuntimeException( '无法获取编年史初始化写入锁，请稍后重试。' );
					}
					$this->lock_held = true;
					try {
						if ( ! file_exists( $paths['master_file'] ) && ! file_exists( $paths['latest_file'] ) ) {
							$this->seed_from_bundle_unlocked( $paths );
						}
					} finally {
						$this->lock_held = false;
						flock( $lock_fp, LOCK_UN );
						fclose( $lock_fp );
					}
				}
				return $this->get_manifest();
			} finally {
				$this->seeding = false;
			}
		}

		return $this->get_manifest();
	}

	/**
	 * Strips draft events so public snapshots & SSR HTML never leak unpublished drafts (H1).
	 */
	public static function build_public_dataset( array $full_dataset ): array {
		$public           = $full_dataset;
		$public['events'] = array_values(
			array_filter(
				is_array( $full_dataset['events'] ?? null ) ? $full_dataset['events'] : array(),
				static fn( $ev ): bool => is_array( $ev ) && ( $ev['status'] ?? 'published' ) !== 'draft'
			)
		);
		return $public;
	}

	private function encode_json_strict( array $data, string $label, bool $pretty = false ): string {
		$flags = JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES;
		if ( $pretty ) {
			$flags |= JSON_PRETTY_PRINT;
		}
		$encoded = wp_json_encode( $data, $flags );
		if ( ! is_string( $encoded ) || '' === $encoded ) {
			throw new RuntimeException( 'JSON 编码失败：' . $label );
		}
		return $encoded;
	}

	private function seed_from_bundle_unlocked( array $paths ): void {
		$raw     = file_get_contents( $paths['seed_file'] );
		$decoded = json_decode( (string) $raw, true );
		if ( ! is_array( $decoded ) ) {
			throw new RuntimeException( '内置编年史种子文件 (history.seed.json) JSON 解析失败。' );
		}
		$this->normalize_and_validate_dataset( $decoded );

		$ver                  = isset( $decoded['version'] ) ? max( 1, (int) $decoded['version'] ) : 1;
		$now_iso              = gmdate( 'Y-m-d\TH:i:s\Z' );
		$decoded['version']   = $ver;
		$decoded['updatedAt'] = $decoded['updatedAt'] ?? $now_iso;
		$decoded['updatedBy'] = $decoded['updatedBy'] ?? 'seed-bootstrap';

		$public_ds   = self::build_public_dataset( $decoded );
		$pub_encoded = $this->encode_json_strict( $public_ds, 'history.public' );
		$mst_encoded = $this->encode_json_strict( $decoded, 'history.master' );
		$hash8       = substr( hash( 'sha256', $pub_encoded ), 0, 8 );
		$snap_name   = "history.v{$ver}.{$hash8}.json";
		$snap_path   = $paths['dir'] . '/' . $snap_name;

		// Commit order: immutable snapshot -> SSR -> private master -> public latest -> manifest (M2)
		$this->atomic_write_raw( $snap_path, $pub_encoded );
		$this->atomic_write_raw( $paths['ssr_file'], $this->build_ssr_html( $public_ds ) );
		$this->atomic_write_raw( $paths['master_file'], $mst_encoded );
		$this->atomic_write_raw( $paths['latest_file'], $pub_encoded );

		$public_manifest = array(
			'currentVersion' => $ver,
			'updatedAt'      => $now_iso,
			'file'           => $snap_name,
		);
		$option_manifest = array(
			'currentVersion' => $ver,
			'updatedAt'      => $now_iso,
			'updatedBy'      => 'seed-bootstrap',
			'displayName'    => 'seed-bootstrap',
			'summary'        => 'Initial history seed bootstrap',
			'timestamp'      => $now_iso,
			'file'           => $snap_name,
		);
		$this->atomic_write_json( $paths['manifest_file'], $public_manifest, true );
		update_option( self::OPTION_MANIFEST, $option_manifest, true );
	}

	public function get_manifest(): array {
		$paths = $this->get_paths();
		$opt   = get_option( self::OPTION_MANIFEST );
		if ( is_array( $opt ) && ! empty( $opt['file'] ) ) {
			$clean_file     = basename( (string) $opt['file'] );
			$opt['fileUrl'] = $this->format_public_url( $paths['url'] . '/' . $clean_file );
			return $opt;
		}

		if ( file_exists( $paths['manifest_file'] ) ) {
			$m = json_decode( (string) file_get_contents( $paths['manifest_file'] ), true );
			if ( is_array( $m ) && ! empty( $m['file'] ) ) {
				$opt_ver = ( is_array( $opt ) && isset( $opt['currentVersion'] ) ) ? (int) $opt['currentVersion'] : 0;
				$m_ver   = isset( $m['currentVersion'] ) ? (int) $m['currentVersion'] : 0;
				if ( $m_ver >= $opt_ver ) {
					update_option( self::OPTION_MANIFEST, $m, true );
				}
				$clean_file   = basename( (string) $m['file'] );
				$m['fileUrl'] = $this->format_public_url( $paths['url'] . '/' . $clean_file );
				return $m;
			}
		}

		$has_store = file_exists( $paths['master_file'] ) || file_exists( $paths['latest_file'] );
		if ( ! $this->seeding && ! $this->seed_attempted && ! $has_store && file_exists( $paths['seed_file'] ) ) {
			return $this->ensure_initialized();
		}

		return array(
			'currentVersion' => 1,
			'updatedAt'      => gmdate( 'Y-m-d\TH:i:s\Z' ),
			'updatedBy'      => 'seed',
			'file'           => 'history.v1.json',
			'fileUrl'        => $this->format_public_url( KISEKI_RELATION_PLUGIN_URL . 'seed/history.seed.json' ),
		);
	}

	public function read_dataset(): array {
		$this->ensure_initialized();
		return $this->read_dataset_unlocked( $this->get_paths() );
	}

	private function read_dataset_unlocked( array $paths ): array {
		if ( file_exists( $paths['master_file'] ) ) {
			$file = $paths['master_file'];
		} elseif ( file_exists( $paths['latest_file'] ) ) {
			$file = $paths['latest_file'];
		} else {
			$file = $paths['seed_file'];
		}
		$raw  = @file_get_contents( $file );
		$data = is_string( $raw ) ? json_decode( $raw, true ) : null;
		if ( ! is_array( $data ) ) {
			error_log( '[kiseki-archive] Failed to decode history dataset JSON: ' . $file );
			throw new RuntimeException( '读取编年史存储文件失败，JSON 内容损坏或不可读。' );
		}
		unset( $data['backupMeta'] );
		return $data;
	}

	public function get_ssr_html(): string {
		$paths = $this->get_paths();
		if ( file_exists( $paths['ssr_file'] ) ) {
			$html = @file_get_contents( $paths['ssr_file'] );
			if ( is_string( $html ) && '' !== $html ) {
				return $html;
			}
		}
		try {
			$dataset = self::build_public_dataset( $this->read_dataset() );
			return $this->build_ssr_html( $dataset );
		} catch ( Throwable $e ) {
			return '';
		}
	}

	private static function escape_ssr_text( string $text ): string {
		return str_replace( array( '[', ']' ), array( '&#91;', '&#93;' ), esc_html( $text ) );
	}

	/**
	 * Builds clean, strictly-escaped semantic HTML for SEO crawlers and no-JS fallback.
	 * Escapes `[` and `]` so WordPress do_shortcode never runs bracket tokens inside event bodies (L8).
	 */
	public function build_ssr_html( array $dataset ): string {
		$events = isset( $dataset['events'] ) && is_array( $dataset['events'] ) ? $dataset['events'] : array();
		$eras   = array();
		foreach ( ( $dataset['eras'] ?? array() ) as $era ) {
			if ( is_array( $era ) && ! empty( $era['id'] ) ) {
				$eras[ (string) $era['id'] ] = (string) ( $era['name'] ?? $era['id'] );
			}
		}

		$out      = array();
		$out[]    = '<section class="kh-ssr-fallback" aria-label="塞姆利亚大陆编年史">';
		$last_era = '';
		foreach ( $events as $ev ) {
			if ( ! is_array( $ev ) || ( $ev['status'] ?? 'published' ) === 'draft' ) {
				continue;
			}
			$era_id = (string) ( $ev['eraId'] ?? '' );
			if ( $era_id !== $last_era && isset( $eras[ $era_id ] ) ) {
				$last_era = $era_id;
				$out[]    = '<h2 class="kh-ssr-era">' . self::escape_ssr_text( $eras[ $era_id ] ) . '</h2>';
			}
			$date_label = is_array( $ev['date'] ?? null ) ? self::format_septian_date( $ev['date'] ) : '';
			$title      = trim( (string) ( $ev['title'] ?? '' ) );
			$body       = trim( (string) ( $ev['bodyMd'] ?? '' ) );
			$out[]      = '<article class="kh-ssr-event">';
			if ( '' !== $date_label ) {
				$out[] = '<time class="kh-ssr-date">' . self::escape_ssr_text( $date_label ) . '</time>';
			}
			if ( '' !== $title ) {
				$out[] = '<h3 class="kh-ssr-title">' . self::escape_ssr_text( $title ) . '</h3>';
			}
			$out[] = '<p class="kh-ssr-body">' . self::escape_ssr_text( $body ) . '</p>';
			$out[] = '</article>';
		}
		$out[] = '</section>';
		return implode( "\n", $out );
	}

	public function list_backups(): array {
		$paths = $this->get_paths();
		if ( ! is_dir( $paths['backups_dir'] ) ) {
			return array();
		}
		$files = glob( $paths['backups_dir'] . '/history.v*.json' );
		if ( ! is_array( $files ) ) {
			return array();
		}
		usort(
			$files,
			static function ( string $a, string $b ): int {
				$ma = (int) @filemtime( $a );
				$mb = (int) @filemtime( $b );
				if ( $ma !== $mb ) {
					return $mb <=> $ma;
				}
				return strnatcasecmp( basename( $b ), basename( $a ) );
			}
		);

		$meta_index = get_option( self::OPTION_BACKUP_META );
		if ( ! is_array( $meta_index ) ) {
			$meta_index = array();
		}

		$out = array();
		foreach ( array_slice( $files, 0, self::MAX_BACKUPS ) as $fp ) {
			$bn = basename( $fp );
			if ( ! preg_match( '/^history\.v(\d+)\.(\d{8}-\d{6})-([a-zA-Z0-9_\-]+)\.json$/', $bn, $m ) ) {
				continue;
			}
			$ver  = (int) $m[1];
			$ts   = substr( $m[2], 0, 4 ) . '-' . substr( $m[2], 4, 2 ) . '-' . substr( $m[2], 6, 2 )
				. ' ' . substr( $m[2], 9, 2 ) . ':' . substr( $m[2], 11, 2 ) . ':' . substr( $m[2], 13, 2 );
			$user = $m[3];
			$meta = isset( $meta_index[ $bn ] ) && is_array( $meta_index[ $bn ] ) ? $meta_index[ $bn ] : array();
			if ( ! empty( $meta['displayName'] ) ) {
				$user = (string) $meta['displayName'];
			} elseif ( ! empty( $meta['previousAuthor'] ) ) {
				$user = (string) $meta['previousAuthor'];
			}

			$out[] = array(
				'file'        => $bn,
				'version'     => $ver,
				'timestamp'   => $ts,
				'user'        => $user,
				'userId'      => isset( $meta['userId'] ) ? (int) $meta['userId'] : 0,
				'displayName' => isset( $meta['displayName'] ) ? (string) $meta['displayName'] : $user,
				'summary'     => isset( $meta['summary'] ) ? (string) $meta['summary'] : '',
				'sizeKb'      => round( (int) @filesize( $fp ) / 1024, 1 ),
			);
		}
		return $out;
	}

	public function mutate_and_publish(
		callable $mutator,
		array|string $actor = 'Editor',
		?int $base_version = null,
		string $summary = '',
		array $touched_post_ids = array(),
		bool $allow_corrupt_current = false
	): array {
		$this->ensure_initialized();

		$actor_id   = 0;
		$actor_name = 'Editor';
		if ( is_array( $actor ) ) {
			$actor_id   = isset( $actor['userId'] ) ? (int) $actor['userId'] : 0;
			$raw_dn     = trim( wp_strip_all_tags( (string) ( $actor['displayName'] ?? '' ) ) );
			$actor_name = '' !== $raw_dn ? $raw_dn : 'Editor';
		} else {
			$raw_dn     = trim( wp_strip_all_tags( $actor ) );
			$actor_name = '' !== $raw_dn ? $raw_dn : 'Editor';
		}
		$clean_summary = sanitize_text_field( mb_substr( trim( $summary ), 0, 240 ) );

		$paths   = $this->get_paths();
		$lock_fp = @fopen( $paths['lock_file'], 'c+' );
		if ( ! $lock_fp ) {
			throw new RuntimeException( '无法打开编年史文件锁 (.history.lock)，请检查 uploads 目录写权限。' );
		}
		if ( ! flock( $lock_fp, LOCK_EX ) ) {
			fclose( $lock_fp );
			throw new RuntimeException( '无法获取编年史写入锁，请稍后重试。' );
		}

		$this->lock_held = true;
		try {
			$current_corrupt = false;
			try {
				$current  = $this->read_dataset_unlocked( $paths );
				$prev_ver = isset( $current['version'] ) ? max( 1, (int) $current['version'] ) : 1;
			} catch ( RuntimeException $e ) {
				if ( ! $allow_corrupt_current ) {
					throw $e;
				}
				$current_corrupt = true;
				$current         = array();
				$opt             = get_option( self::OPTION_MANIFEST );
				$prev_ver        = ( is_array( $opt ) && isset( $opt['currentVersion'] ) ) ? max( 1, (int) $opt['currentVersion'] ) : 1;
				$qts             = gmdate( 'Ymd-His' );
				if ( file_exists( $paths['master_file'] ) ) {
					@rename( $paths['master_file'], $paths['backups_dir'] . "/corrupt.master.{$qts}.json" );
				}
				if ( file_exists( $paths['latest_file'] ) ) {
					@rename( $paths['latest_file'], $paths['backups_dir'] . "/corrupt.latest.{$qts}.json" );
				}
			}

			if ( null !== $base_version && $base_version !== $prev_ver ) {
				throw new Kiseki_Relation_Conflict_Exception(
					sprintf( '版本冲突：当前最新编年史为 v%d（请求基于旧版 v%d），请刷新后重试。', $prev_ver, $base_version ),
					$prev_ver
				);
			}

			$next = $mutator( $current );
			if ( ! is_array( $next ) ) {
				throw new InvalidArgumentException( '编年史变更处理器返回了无效数据结构。' );
			}
			$this->normalize_and_validate_dataset( $next );

			$now_iso = gmdate( 'Y-m-d\TH:i:s\Z' );

			if ( ! $current_corrupt && ! empty( $current ) ) {
				$prev_author = isset( $current['updatedBy'] ) && '' !== trim( (string) $current['updatedBy'] )
					? trim( (string) $current['updatedBy'] )
					: 'editor';
				$safe_author = trim( (string) preg_replace( '/[^a-zA-Z0-9_\-]+/', '-', $prev_author ), '-' );
				$safe_author = '' !== $safe_author ? substr( $safe_author, 0, 40 ) : 'editor';

				$backup_name = sprintf( 'history.v%d.%s-%s.json', $prev_ver, gmdate( 'Ymd-His' ), $safe_author );
				$backup_path = $paths['backups_dir'] . '/' . $backup_name;
				$backup_copy = $current;
				$backup_copy['backupMeta'] = array(
					'version'        => $prev_ver,
					'previousAuthor' => $prev_author,
					'userId'         => $actor_id,
					'displayName'    => $actor_name,
					'summary'        => $clean_summary,
					'backedUpAt'     => $now_iso,
				);
				$this->atomic_write_json( $backup_path, $backup_copy, false );

				$meta_index = get_option( self::OPTION_BACKUP_META );
				if ( ! is_array( $meta_index ) ) {
					$meta_index = array();
				}
				$meta_index[ $backup_name ] = $backup_copy['backupMeta'];
				$this->prune_backups_unlocked( $paths['backups_dir'], $meta_index );
				update_option( self::OPTION_BACKUP_META, $meta_index, false );
			}

			$next_ver              = $prev_ver + 1;
			$next['schemaVersion'] = 1;
			$next['version']       = $next_ver;
			$next['updatedAt']     = $now_iso;
			$next['updatedBy']     = $actor_name;
			unset( $next['backupMeta'] );

			$public_next = self::build_public_dataset( $next );
			$pub_encoded = $this->encode_json_strict( $public_next, 'history.public' );
			$mst_encoded = $this->encode_json_strict( $next, 'history.master' );
			$hash8       = substr( hash( 'sha256', $pub_encoded ), 0, 8 );
			$snap_name   = "history.v{$next_ver}.{$hash8}.json";
			$snap_path   = $paths['dir'] . '/' . $snap_name;

			// Atomic commit order: immutable snapshot -> SSR -> private master -> public latest -> manifest (M2)
			$this->atomic_write_raw( $snap_path, $pub_encoded );
			$this->atomic_write_raw( $paths['ssr_file'], $this->build_ssr_html( $public_next ) );
			$this->atomic_write_raw( $paths['master_file'], $mst_encoded );
			$this->atomic_write_raw( $paths['latest_file'], $pub_encoded );

			$public_manifest = array(
				'currentVersion' => $next_ver,
				'updatedAt'      => $now_iso,
				'file'           => $snap_name,
			);
			$option_manifest = array(
				'currentVersion' => $next_ver,
				'updatedAt'      => $now_iso,
				'updatedBy'      => $actor_name,
				'userId'         => $actor_id,
				'displayName'    => $actor_name,
				'summary'        => $clean_summary,
				'timestamp'      => $now_iso,
				'file'           => $snap_name,
			);
			$this->atomic_write_json( $paths['manifest_file'], $public_manifest, true );
			update_option( self::OPTION_MANIFEST, $option_manifest, true );

			$this->prune_old_snapshots_unlocked( $paths['dir'], $snap_name );
			$this->flush_caches( $touched_post_ids );

			$option_manifest['fileUrl'] = $this->format_public_url( $paths['url'] . '/' . $snap_name );

			return array(
				'dataset'  => $next,
				'manifest' => $option_manifest,
				'backups'  => $this->list_backups(),
			);
		} finally {
			$this->lock_held = false;
			flock( $lock_fp, LOCK_UN );
			fclose( $lock_fp );
		}
	}

	public function restore_backup( string $backup_filename, array|string $actor = 'Editor', ?int $base_version = null ): array {
		$clean = basename( trim( $backup_filename ) );
		if ( ! preg_match( '/^history\.v\d+\.\d{8}-\d{6}-[a-zA-Z0-9_\-]+\.json$/', $clean ) ) {
			throw new InvalidArgumentException( '非法的备份文件名。' );
		}
		$paths  = $this->get_paths();
		$target = $paths['backups_dir'] . '/' . $clean;
		if ( ! is_file( $target ) ) {
			throw new InvalidArgumentException( '指定的历史备份文件不存在。' );
		}
		$raw     = @file_get_contents( $target );
		$decoded = is_string( $raw ) ? json_decode( $raw, true ) : null;
		if ( ! is_array( $decoded ) ) {
			throw new RuntimeException( '历史备份文件已损坏，无法解析 JSON。' );
		}
		unset( $decoded['backupMeta'] );

		return $this->mutate_and_publish(
			static fn(): array => $decoded,
			$actor,
			$base_version,
			'回滚备份：' . $clean,
			array(),
			true
		);
	}

	public function normalize_and_validate_dataset( array &$dataset ): void {
		if (
			! isset( $dataset['eras'], $dataset['regions'], $dataset['games'], $dataset['events'] )
			|| ! is_array( $dataset['eras'] )
			|| ! is_array( $dataset['regions'] )
			|| ! is_array( $dataset['games'] )
			|| ! is_array( $dataset['events'] )
		) {
			throw new InvalidArgumentException( '编年史数据集必须包含 eras、regions、games 和 events 数组。' );
		}
		if ( empty( $dataset['eras'] ) || empty( $dataset['regions'] ) ) {
			throw new InvalidArgumentException( 'eras 和 regions 不能为空。' );
		}

		$game_ids = array();
		foreach ( $dataset['games'] as $g ) {
			if ( ! is_array( $g ) || empty( $g['id'] ) || empty( $g['title'] ) ) {
				throw new InvalidArgumentException( '作品节点必须包含有效的 id 与 title。' );
			}
			$gid = (string) $g['id'];
			if ( isset( $game_ids[ $gid ] ) ) {
				throw new InvalidArgumentException( '存在重复的作品节点 ID：' . $gid );
			}
			$game_ids[ $gid ] = true;
		}
		usort(
			$dataset['games'],
			static fn( array $a, array $b ): int => ( (int) ( $a['order'] ?? 0 ) ) <=> ( (int) ( $b['order'] ?? 0 ) )
		);

		$seen_event_ids = array();
		foreach ( $dataset['events'] as $idx => $ev ) {
			if ( ! is_array( $ev ) ) {
				throw new InvalidArgumentException( "事件 #$idx 不是有效对象。" );
			}
			$eid = trim( (string) ( $ev['id'] ?? '' ) );
			if ( '' === $eid || isset( $seen_event_ids[ $eid ] ) ) {
				throw new InvalidArgumentException( '存在空或重复的事件 ID：' . $eid );
			}
			$seen_event_ids[ $eid ] = true;

			$date = $ev['date'] ?? null;
			if ( ! is_array( $date ) || ! in_array( (string) ( $date['epoch'] ?? '' ), self::VALID_EPOCHS, true ) ) {
				throw new InvalidArgumentException( "事件 {$eid} 缺少合法的 date.epoch。" );
			}
			$era_id = (string) ( $ev['eraId'] ?? '' );
			if ( ! in_array( $era_id, self::VALID_ERAS, true ) ) {
				throw new InvalidArgumentException( "事件 {$eid} 的时代分类不合法：{$era_id}" );
			}
			$cat = (string) ( $ev['category'] ?? '' );
			if ( ! in_array( $cat, self::VALID_CATEGORIES, true ) ) {
				throw new InvalidArgumentException( "事件 {$eid} 的事件类别不合法：{$cat}" );
			}
			$imp = (string) ( $ev['importance'] ?? '' );
			if ( ! in_array( $imp, self::VALID_IMPORTANCE, true ) ) {
				throw new InvalidArgumentException( "事件 {$eid} 的重要度不合法：{$imp}" );
			}
			$rids = $ev['regionIds'] ?? array();
			if ( ! is_array( $rids ) || empty( $rids ) ) {
				throw new InvalidArgumentException( "事件 {$eid} 至少需要包含一个国家/地域标签。" );
			}
			foreach ( $rids as $rid ) {
				if ( ! in_array( (string) $rid, self::VALID_REGIONS, true ) ) {
					throw new InvalidArgumentException( "事件 {$eid} 包含非法地域标签：{$rid}" );
				}
			}
			if ( ! empty( $ev['gameId'] ) && ! isset( $game_ids[ (string) $ev['gameId'] ] ) ) {
				throw new InvalidArgumentException( "事件 {$eid} 引用了不存在的作品节点：{$ev['gameId']}" );
			}
			if ( '' === trim( (string) ( $ev['bodyMd'] ?? '' ) ) ) {
				throw new InvalidArgumentException( "事件 {$eid} 正文不能为空。" );
			}

			$dataset['events'][ $idx ]['sortKey'] = self::compute_sort_key( $date );
		}

		usort(
			$dataset['events'],
			static function ( array $a, array $b ): int {
				$cmp = ( (int) $a['sortKey'] ) <=> ( (int) $b['sortKey'] );
				return 0 !== $cmp ? $cmp : strcmp( (string) $a['id'], (string) $b['id'] );
			}
		);
	}

	private function atomic_write_json( string $dest, array $data, bool $pretty ): void {
		$encoded = $this->encode_json_strict( $data, basename( $dest ), $pretty );
		$this->atomic_write_raw( $dest, $encoded );
	}

	private function atomic_write_raw( string $dest, string $content ): void {
		$tmp = $dest . '.tmp.' . getmypid() . '.' . uniqid( '', true );
		$ok  = @file_put_contents( $tmp, $content, LOCK_EX );
		if ( false === $ok ) {
			@unlink( $tmp );
			throw new RuntimeException( '写入临时文件失败，请检查 uploads 目录权限：' . basename( $dest ) );
		}
		if ( ! @rename( $tmp, $dest ) ) {
			@unlink( $tmp );
			throw new RuntimeException( '原子替换文件失败：' . basename( $dest ) );
		}
		@chmod( $dest, 0644 );
	}

	private function prune_backups_unlocked( string $backups_dir, array &$meta_index ): void {
		$files = glob( $backups_dir . '/history.v*.json' );
		if ( ! is_array( $files ) || count( $files ) <= self::MAX_BACKUPS ) {
			return;
		}
		usort( $files, static fn( string $a, string $b ): int => ( (int) @filemtime( $b ) ) <=> ( (int) @filemtime( $a ) ) );
		foreach ( array_slice( $files, self::MAX_BACKUPS ) as $old ) {
			$bn = basename( $old );
			@unlink( $old );
			unset( $meta_index[ $bn ] );
		}
	}

	private function prune_old_snapshots_unlocked( string $dir, string $keep_current ): void {
		$files = glob( $dir . '/history.v*.json' );
		if ( ! is_array( $files ) || count( $files ) <= self::MIN_SNAPSHOTS_KEEP ) {
			return;
		}
		usort( $files, static fn( string $a, string $b ): int => ( (int) @filemtime( $b ) ) <=> ( (int) @filemtime( $a ) ) );
		$now = time();
		foreach ( array_slice( $files, self::MIN_SNAPSHOTS_KEEP ) as $fp ) {
			if ( basename( $fp ) === $keep_current ) {
				continue;
			}
			$mtime = (int) @filemtime( $fp );
			if ( $now - $mtime >= self::SNAPSHOT_MIN_AGE_SEC ) {
				@unlink( $fp );
			}
		}
	}

	private function flush_caches( array $touched_post_ids = array() ): void {
		$post_ids = array();
		if ( function_exists( 'get_page_by_path' ) ) {
			$hist_page = get_page_by_path( 'history' );
			if ( $hist_page && ! empty( $hist_page->ID ) ) {
				$post_ids[] = (int) $hist_page->ID;
			}
		}
		foreach ( $touched_post_ids as $pid ) {
			if ( is_numeric( $pid ) && (int) $pid > 0 ) {
				$post_ids[] = (int) $pid;
			}
		}
		$post_ids = array_values( array_unique( $post_ids ) );

		foreach ( $post_ids as $pid ) {
			if ( function_exists( 'clean_post_cache' ) ) {
				clean_post_cache( $pid );
			}
			if ( function_exists( 'delete_post_meta' ) ) {
				delete_post_meta( $pid, '_elementor_element_cache' );
			}
			if ( function_exists( 'w3tc_flush_post' ) ) {
				w3tc_flush_post( $pid );
			}
		}
		if ( function_exists( 'w3tc_flush_url' ) && function_exists( 'home_url' ) ) {
			w3tc_flush_url( home_url( '/history/' ) );
		}
	}
}
