<?php
/**
 * Standalone behavioral unit tests for Kiseki_History_Json_Store.
 * Runs cleanly under standard PHP CLI (8.1+) without requiring a live MySQL/WordPress database.
 */

declare(strict_types=1);

define( 'ABSPATH', __DIR__ . '/' );

$kh_tmp_root = sys_get_temp_dir() . '/kh-php-test-' . getmypid() . '-' . uniqid();
mkdir( $kh_tmp_root . '/plugin/seed', 0777, true );
mkdir( $kh_tmp_root . '/uploads', 0777, true );

define( 'KISEKI_RELATION_PLUGIN_DIR', $kh_tmp_root . '/plugin/' );
define( 'KISEKI_RELATION_PLUGIN_URL', 'https://example.test/wp-content/plugins/kiseki-archive/' );

$GLOBALS['kh_options']       = array();
$GLOBALS['kh_deleted_meta']  = array();
$GLOBALS['kh_flushed_posts'] = array();
$GLOBALS['kh_flushed_urls']  = array();

function wp_upload_dir(): array {
	global $kh_tmp_root;
	return array(
		'basedir' => $kh_tmp_root . '/uploads',
		'baseurl' => 'https://example.test/wp-content/uploads',
	);
}
function trailingslashit( string $s ): string {
	return rtrim( $s, '/\\' ) . '/';
}
function wp_mkdir_p( string $dir ): bool {
	return is_dir( $dir ) || mkdir( $dir, 0777, true );
}
function apply_filters( string $tag, $value ) {
	return $value;
}
function get_option( string $key, $default = false ) {
	return $GLOBALS['kh_options'][ $key ] ?? $default;
}
function update_option( string $key, $val, $autoload = null ): bool {
	$GLOBALS['kh_options'][ $key ] = $val;
	return true;
}
function wp_json_encode( $data, int $options = 0, int $depth = 512 ) {
	return json_encode( $data, $options, $depth );
}
function wp_strip_all_tags( string $text ): string {
	return strip_tags( $text );
}
function sanitize_text_field( string $str ): string {
	return trim( strip_tags( $str ) );
}
function esc_html( string $text ): string {
	return htmlspecialchars( $text, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8' );
}
function home_url( string $path = '/' ): string {
	return 'https://example.test' . $path;
}
function get_page_by_path( string $path ) {
	if ( 'history' === $path ) {
		return (object) array( 'ID' => 2902 );
	}
	return null;
}
function clean_post_cache( int $post_id ): void {}
function delete_post_meta( int $post_id, string $meta_key ): bool {
	$GLOBALS['kh_deleted_meta'][] = array( $post_id, $meta_key );
	return true;
}
function w3tc_flush_post( int $post_id ): void {
	$GLOBALS['kh_flushed_posts'][] = $post_id;
}
function w3tc_flush_url( string $url ): void {
	$GLOBALS['kh_flushed_urls'][] = $url;
}

require_once dirname( __DIR__ ) . '/wp-plugin/kiseki-archive/includes/class-history-store.php';

function kh_cleanup_dir( string $dir ): void {
	if ( ! is_dir( $dir ) ) {
		return;
	}
	foreach ( scandir( $dir ) as $item ) {
		if ( '.' === $item || '..' === $item ) {
			continue;
		}
		$p = $dir . '/' . $item;
		if ( is_dir( $p ) ) {
			kh_cleanup_dir( $p );
		} else {
			unlink( $p );
		}
	}
	rmdir( $dir );
}

function kh_assert( bool $cond, string $msg ): void {
	if ( ! $cond ) {
		fwrite( STDERR, "FAIL: {$msg}\n" );
		exit( 1 );
	}
}

try {
	// 1. Verify sortKey formula parity with TypeScript/Python
	$k_aug = Kiseki_History_Json_Store::compute_sort_key( array( 'epoch' => 'septian', 'year' => 1205, 'month' => 8, 'tieBreaker' => 10 ) );
	$k_aut = Kiseki_History_Json_Store::compute_sort_key( array( 'epoch' => 'septian', 'year' => 1205, 'season' => 'autumn', 'tieBreaker' => 10 ) );
	$k_oct = Kiseki_History_Json_Store::compute_sort_key( array( 'epoch' => 'septian', 'year' => 1205, 'month' => 10, 'tieBreaker' => 10 ) );
	kh_assert( $k_aug < $k_aut && $k_aut < $k_oct, 'Season autumn sorts between August and October' );
	kh_assert( 212092431999 === Kiseki_History_Json_Store::compute_sort_key( array( 'epoch' => 'septian', 'year' => 1209, 'month' => 12, 'day' => 31, 'tieBreaker' => 999 ) ), 'Exact decimal sortKey parity' );

	// 2. Seed initialization + SSR HTML generation
	$seed = array(
		'schemaVersion' => 1,
		'version'       => 1,
		'updatedAt'     => '2026-12-23T00:00:00Z',
		'updatedBy'     => 'test-seed',
		'eras'          => array(
			array( 'id' => 'post_orbal', 'name' => '导力革命后', 'shortName' => '导力革命后', 'rangeLabel' => 'S.1150~1200', 'order' => 30, 'accent' => '#38bdf8' ),
		),
		'regions'       => array(
			array( 'id' => 'erebonia', 'name' => '埃雷波尼亚帝国', 'shortName' => '埃雷波尼亚', 'order' => 30, 'accent' => '#f59e0b' ),
		),
		'games'         => array(
			array( 'id' => 'sora_sc', 'title' => '空之轨迹SC', 'yearLabel' => 'S.1202-1203', 'eraId' => 'modern_arcs', 'regionId' => 'liberl', 'accent' => '#10b981', 'anchorSortKey' => 212020000000, 'order' => 20 ),
		),
		'events'        => array(
			array(
				'id'         => 'ev_1192',
				'date'       => array( 'epoch' => 'septian', 'year' => 1192, 'month' => 4, 'day' => 23, 'tieBreaker' => 10 ),
				'sortKey'    => 0,
				'eraId'      => 'post_orbal',
				'title'      => '哈梅尔惨案 <script>alert(1)</script>',
				'bodyMd'     => '卡琳去世，莱恩哈特与约修亚逃离。',
				'category'   => 'war',
				'importance' => 'milestone',
				'regionIds'  => array( 'erebonia' ),
				'entityIds'  => array(),
				'status'     => 'published',
			),
		),
	);
	file_put_contents( $kh_tmp_root . '/plugin/seed/history.seed.json', json_encode( $seed, JSON_UNESCAPED_UNICODE ) );

	$store    = new Kiseki_History_Json_Store();
	$manifest = $store->ensure_initialized();
	kh_assert( 1 === (int) $manifest['currentVersion'], 'Initial seed version is 1' );

	$ssr = $store->get_ssr_html();
	kh_assert( str_contains( $ssr, 'S.1192年4月23日' ), 'SSR HTML contains formatted date' );
	kh_assert( ! str_contains( $ssr, '<script>' ), 'SSR HTML escapes script tags' );
	kh_assert( str_contains( $ssr, '&lt;script&gt;' ), 'SSR HTML preserves escaped text' );

	// 3. Mutation auto-sorts newly inserted earlier event BEFORE 1192 and flushes /history/ cache
	$res = $store->mutate_and_publish(
		static function ( array $ds ): array {
			$ds['events'][] = array(
				'id'         => 'ev_1150',
				'date'       => array( 'epoch' => 'septian', 'year' => 1150, 'tieBreaker' => 10 ),
				'sortKey'    => 0,
				'eraId'      => 'post_orbal',
				'title'      => '导力革命开始',
				'bodyMd'     => '爱普斯坦博士发明导力器。',
				'category'   => 'tech',
				'importance' => 'milestone',
				'regionIds'  => array( 'erebonia' ),
				'entityIds'  => array(),
				'status'     => 'published',
			);
			return $ds;
		},
		array( 'userId' => 2, 'displayName' => 'Editor' ),
		1,
		'新增 S.1150 导力革命'
	);

	kh_assert( 2 === (int) $res['dataset']['version'], 'Version bumped to 2' );
	kh_assert( 'ev_1150' === $res['dataset']['events'][0]['id'], 'Earlier S.1150 event auto-sorted before S.1192' );
	kh_assert( in_array( 2902, $GLOBALS['kh_flushed_posts'], true ), 'Flushed /history/ page ID 2902' );
	kh_assert( in_array( 'https://example.test/history/', $GLOBALS['kh_flushed_urls'], true ), 'Flushed /history/ URL' );

	// 4. Optimistic lock conflict test (baseVersion 1 when current is 2)
	$conflict_thrown = false;
	try {
		$store->mutate_and_publish( static fn( array $d ): array => $d, 'Editor', 1, 'stale' );
	} catch ( Kiseki_Relation_Conflict_Exception $e ) {
		$conflict_thrown = true;
		kh_assert( 2 === $e->getCode(), 'Conflict exception carries currentVersion 2' );
	}
	kh_assert( $conflict_thrown, 'Stale baseVersion triggers conflict exception' );

	// 5. Rolling backup & restore
	$backups = $store->list_backups();
	kh_assert( count( $backups ) === 1, 'One rolling backup recorded' );
	$restored = $store->restore_backup( $backups[0]['file'], 'Editor', 2 );
	kh_assert( 3 === (int) $restored['dataset']['version'], 'Restore bumps version to 3' );
	kh_assert( 1 === count( $restored['dataset']['events'] ), 'Restored dataset has original 1 event' );

	// 6. H1 draft isolation + L8 shortcode bracket escaping in SSR HTML
	$draft_res = $store->mutate_and_publish(
		static function ( array $ds ): array {
			$ds['events'][] = array(
				'id'         => 'ev_secret_draft',
				'date'       => array( 'epoch' => 'septian', 'year' => 1210, 'tieBreaker' => 10 ),
				'sortKey'    => 0,
				'eraId'      => 'post_orbal',
				'title'      => '未公开草稿',
				'bodyMd'     => '绝密草稿正文 [kiseki_history]',
				'category'   => 'story',
				'importance' => 'detail',
				'regionIds'  => array( 'erebonia' ),
				'entityIds'  => array(),
				'status'     => 'draft',
			);
			$ds['events'][0]['bodyMd'] .= ' [shortcode_test]';
			return $ds;
		},
		'Editor',
		3,
		'新增草稿事件'
	);
	kh_assert( 2 === count( $draft_res['dataset']['events'] ), 'Admin master retains draft event' );
	$paths      = $store->get_paths();
	$public_raw = (string) file_get_contents( $paths['latest_file'] );
	kh_assert( ! str_contains( $public_raw, 'ev_secret_draft' ), 'H1: Public history.latest.json strips draft events' );
	$ssr_after  = $store->get_ssr_html();
	kh_assert( ! str_contains( $ssr_after, '[shortcode_test]' ), 'L8: SSR HTML escapes raw shortcode brackets' );
	kh_assert( str_contains( $ssr_after, '&#91;shortcode_test&#93;' ), 'L8: SSR HTML encodes brackets as HTML entities' );

	// 7. H6 corrupt master recovery via restore_backup
	file_put_contents( $paths['master_file'], '{corrupt-json' );
	$bks_before_corrupt = $store->list_backups();
	kh_assert( count( $bks_before_corrupt ) >= 1, 'Backups remain readable while master is corrupt' );
	$recovered = $store->restore_backup( $bks_before_corrupt[0]['file'], 'Editor', null );
	kh_assert( 5 === (int) $recovered['dataset']['version'], 'H6: Corrupt master recovered cleanly to v5' );

	echo "PASS: Kiseki_History_Json_Store unit tests (7/7 groups passed).\n";
} finally {
	kh_cleanup_dir( $kh_tmp_root );
}
