<?php
/**
 * Standalone behavioral unit tests for Kiseki_Relation_Json_Store.
 * Runs cleanly under standard PHP CLI (8.1+) without requiring a live MySQL/WordPress database.
 */

declare(strict_types=1);

define( 'ABSPATH', __DIR__ . '/' );

$kr_tmp_root = sys_get_temp_dir() . '/kr-php-test-' . getmypid() . '-' . uniqid();
mkdir( $kr_tmp_root . '/plugin/seed', 0777, true );
mkdir( $kr_tmp_root . '/uploads', 0777, true );

define( 'KISEKI_RELATION_PLUGIN_DIR', $kr_tmp_root . '/plugin/' );
define( 'KISEKI_RELATION_PLUGIN_URL', 'https://example.test/wp-content/plugins/kiseki-relation-graph/' );

$GLOBALS['kr_options']       = array();
$GLOBALS['kr_deleted_meta']  = array();
$GLOBALS['kr_flushed_posts'] = array();
$GLOBALS['kr_flushed_urls']  = array();

function wp_upload_dir(): array {
	global $kr_tmp_root;
	return array(
		'basedir' => $kr_tmp_root . '/uploads',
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
	return $GLOBALS['kr_options'][ $key ] ?? $default;
}
function update_option( string $key, $val, $autoload = null ): bool {
	$GLOBALS['kr_options'][ $key ] = $val;
	return true;
}
function wp_cache_delete( string $key, string $group = '' ): bool {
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
function sanitize_file_name( string $name ): string {
	return preg_replace( '/[^a-zA-Z0-9._-]/', '-', $name );
}
function home_url( string $path = '/' ): string {
	return 'https://example.test' . $path;
}
function set_url_scheme( string $url, string $scheme ): string {
	return preg_replace( '/^https?/', $scheme, $url );
}
function get_page_by_path( string $path ) {
	if ( 'relations' === $path ) {
		return (object) array( 'ID' => 15454 );
	}
	return null;
}
function delete_post_meta( int $post_id, string $meta_key ): bool {
	$GLOBALS['kr_deleted_meta'][] = array( $post_id, $meta_key );
	return true;
}
function w3tc_flush_post( int $post_id ): void {
	$GLOBALS['kr_flushed_posts'][] = $post_id;
}
function w3tc_flush_url( string $url ): void {
	$GLOBALS['kr_flushed_urls'][] = $url;
}

require_once dirname( __DIR__ ) . '/wp-plugin/kiseki-relation-graph/includes/class-json-store.php';

function kr_cleanup_dir( string $dir ): void {
	if ( ! is_dir( $dir ) ) {
		return;
	}
	foreach ( scandir( $dir ) as $item ) {
		if ( '.' === $item || '..' === $item ) {
			continue;
		}
		$p = $dir . '/' . $item;
		is_dir( $p ) ? kr_cleanup_dir( $p ) : @unlink( $p );
	}
	@rmdir( $dir );
}

register_shutdown_function(
	static function () use ( $kr_tmp_root ): void {
		kr_cleanup_dir( $kr_tmp_root );
	}
);

function kr_assert( bool $cond, string $msg ): void {
	if ( ! $cond ) {
		fwrite( STDERR, "FAIL: {$msg}\n" );
		exit( 1 );
	}
}

$seed_payload = array(
	'version'   => 1,
	'arcs'      => array(
		array(
			'id'        => 'kuro',
			'name'      => '黎之轨迹',
			'shortName' => '黎轨',
			'order'     => 40,
			'accent'    => '#38bdf8',
		),
	),
	'entities'  => array(
		array(
			'id'            => 'calvard',
			'canonicalName' => '卡尔瓦德共和国',
			'entityType'    => 'nation',
			'arcs'          => array( 'kuro' ),
		),
		array(
			'id'            => 'van',
			'canonicalName' => '范恩',
			'entityType'    => 'character',
			'nationId'      => 'calvard',
			'wpPostId'      => 101,
			'arcs'          => array( 'kuro' ),
		),
		array(
			'id'            => 'agnes',
			'canonicalName' => '亚妮艾丝',
			'entityType'    => 'character',
			'nationId'      => 'calvard',
			'wpPostId'      => 102,
			'arcs'          => array( 'kuro' ),
		),
	),
	'relations' => array(
		array(
			'id'        => 'rel-1',
			'source'    => 'van',
			'target'    => 'agnes',
			'category'  => 'ally',
			'label'     => '搭档',
			'direction' => 'bidirectional',
			'weight'    => 4,
			'arcs'      => array( 'kuro' ),
		),
	),
);

file_put_contents(
	KISEKI_RELATION_PLUGIN_DIR . 'seed/zemuria.seed.json',
	json_encode( $seed_payload, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT )
);

// 1. Bootstrap seeding & directory guards
$store    = new Kiseki_Relation_Json_Store();
$manifest = $store->ensure_initialized();
$paths    = $store->get_paths();

kr_assert( 1 === (int) $manifest['currentVersion'], 'Initial manifest version should be 1' );
kr_assert( file_exists( $paths['dir'] . '/index.php' ), 'Uploads index.php guard must exist' );
kr_assert( file_exists( $paths['backups_dir'] . '/.htaccess' ), 'Backups .htaccess guard must exist' );
kr_assert( ! isset( $manifest['userId'] ), 'Public manifest must not expose userId' );

// 2. Atomic mutation, version bump, backup creation & lazy touched post cache invalidation
$touched = array();
$res     = $store->mutate_and_publish(
	static function ( array $ds ) use ( &$touched ): array {
		$touched[]                     = 101;
		$ds['relations'][0]['label']   = '解决事务所核心搭档';
		return $ds;
	},
	array(
		'userId'      => 7,
		'displayName' => 'TestEditor',
	),
	1,
	'Update relation label',
	static function () use ( &$touched ): array {
		return $touched;
	}
);

kr_assert( 2 === (int) $res['manifest']['currentVersion'], 'Mutation should bump version to 2' );
kr_assert( file_exists( $paths['dir'] . '/zemuria.v2.json' ), 'Immutable snapshot v2 must exist' );
kr_assert( count( $store->list_backups() ) === 1, 'Rolling backup of v1 must be recorded' );
kr_assert( in_array( 15454, $GLOBALS['kr_flushed_posts'], true ), 'Relations page #15454 must be cache-flushed' );
kr_assert( in_array( 101, $GLOBALS['kr_flushed_posts'], true ), 'Touched post #101 must be cache-flushed' );

// 3. Optimistic locking conflict detection
$conflict_caught = false;
try {
	$store->mutate_and_publish(
		static fn( array $ds ): array => $ds,
		'TestEditor',
		1
	);
} catch ( Kiseki_Relation_Conflict_Exception $e ) {
	$conflict_caught = true;
}
kr_assert( $conflict_caught, 'Stale baseVersion=1 against v2 must throw Kiseki_Relation_Conflict_Exception' );

// 4. Referential integrity rejections (self-loop & cyclic supersedesId)
$self_loop_rejected = false;
try {
	$store->mutate_and_publish(
		static function ( array $ds ): array {
			$ds['relations'][] = array(
				'id'        => 'rel-self',
				'source'    => 'van',
				'target'    => 'van',
				'category'  => 'ally',
				'label'     => 'self',
				'direction' => 'bidirectional',
				'arcs'      => array( 'kuro' ),
			);
			return $ds;
		}
	);
} catch ( InvalidArgumentException $e ) {
	$self_loop_rejected = true;
}
kr_assert( $self_loop_rejected, 'Self-loop relation must be rejected with InvalidArgumentException' );

$cycle_rejected = false;
try {
	$store->mutate_and_publish(
		static function ( array $ds ): array {
			$ds['relations'][0]['supersedesId'] = 'rel-2';
			$ds['relations'][]                  = array(
				'id'           => 'rel-2',
				'source'       => 'van',
				'target'       => 'agnes',
				'category'     => 'ally',
				'label'        => 'cycle',
				'direction'    => 'bidirectional',
				'arcs'         => array( 'kuro' ),
				'supersedesId' => 'rel-1',
			);
			return $ds;
		}
	);
} catch ( InvalidArgumentException $e ) {
	$cycle_rejected = true;
}
kr_assert( $cycle_rejected, 'Cyclic supersedesId chain must be rejected with InvalidArgumentException' );

echo "PHP store tests OK (4 assertions groups passed).\n";
