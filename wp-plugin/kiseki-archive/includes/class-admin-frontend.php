<?php
/**
 * Registers WP Admin Studio Menu (open to Editors & Administrators),
 * secondary Continental Chronicle submenu, CPT Relationship Meta Box,
 * WP Admin Bar shortcuts, Shortcodes ([kiseki_relation], [kiseki_history]),
 * and Gutenberg Blocks (kiseki/relation-graph, kiseki/history-chronicle).
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Kiseki_Relation_Admin_Frontend {

	private Kiseki_Relation_Json_Store $store;
	private Kiseki_History_Json_Store $history_store;
	private bool $viewer_enqueued         = false;
	private bool $history_viewer_enqueued = false;

	public function __construct(
		Kiseki_Relation_Json_Store $store,
		?Kiseki_History_Json_Store $history_store = null
	) {
		$this->store         = $store;
		$this->history_store = $history_store ?? new Kiseki_History_Json_Store();
	}

	public function register_hooks(): void {
		add_action( 'admin_menu', array( $this, 'register_admin_menu' ) );
		add_action( 'admin_enqueue_scripts', array( $this, 'enqueue_admin_assets' ) );
		add_action( 'add_meta_boxes', array( $this, 'register_cpt_meta_boxes' ) );
		add_action( 'admin_bar_menu', array( $this, 'add_admin_bar_shortcuts' ), 92 );
		add_shortcode( 'kiseki_relation', array( $this, 'render_shortcode' ) );
		add_shortcode( 'kiseki_history', array( $this, 'render_history_shortcode' ) );
		add_action( 'init', array( $this, 'register_gutenberg_block' ) );
	}

	/**
	 * Registers top-level WP Admin menu (`轨迹设定集`) with submenus:
	 * 1. `人物关系图` (kiseki-relation-studio)
	 * 2. `大陆编年史` (kiseki-history-studio)
	 * Accessible to BOTH Editors and Administrators.
	 */
	public function register_admin_menu(): void {
		$cap = current_user_can( KISEKI_RELATION_CAP ) ? KISEKI_RELATION_CAP : 'edit_others_posts';
		add_menu_page(
			'轨迹设定集 · 人物关系图谱',
			'轨迹设定集',
			$cap,
			'kiseki-relation-studio',
			array( $this, 'render_admin_studio_page' ),
			'dashicons-index-card',
			28
		);
		add_submenu_page(
			'kiseki-relation-studio',
			'人物关系图谱',
			'人物关系图',
			$cap,
			'kiseki-relation-studio',
			array( $this, 'render_admin_studio_page' )
		);
		add_submenu_page(
			'kiseki-relation-studio',
			'塞姆利亚大陆编年史',
			'大陆编年史',
			$cap,
			'kiseki-history-studio',
			array( $this, 'render_history_studio_page' )
		);
	}

	public function render_admin_studio_page(): void {
		if ( ! kiseki_relation_user_can_manage() ) {
			wp_die( esc_html__( '您没有访问轨迹关系图工作台的权限。', 'kiseki-archive' ) );
		}
		echo '<div id="kiseki-relation-admin-root"></div>';
	}

	public function render_history_studio_page(): void {
		if ( ! kiseki_relation_user_can_manage() ) {
			wp_die( esc_html__( '您没有访问大陆编年史工坊的权限。', 'kiseki-archive' ) );
		}
		echo '<div id="kiseki-history-admin-root"></div>';
	}

	public function add_admin_bar_shortcuts( WP_Admin_Bar $bar ): void {
		if ( is_admin() || ! is_singular() || ! kiseki_relation_user_can_manage() ) {
			return;
		}
		$post = get_queried_object();
		if ( ! ( $post instanceof WP_Post ) ) {
			return;
		}
		$content = (string) $post->post_content;
		$slug    = (string) $post->post_name;
		if ( 'history' === $slug || str_contains( $content, '[kiseki_history' ) ) {
			$bar->add_node(
				array(
					'id'    => 'kr-edit-history-studio',
					'title' => '用编年史工坊编辑',
					'href'  => admin_url( 'admin.php?page=kiseki-history-studio' ),
				)
			);
		}
		if ( 'relations' === $slug || str_contains( $content, '[kiseki_relation' ) ) {
			$bar->add_node(
				array(
					'id'    => 'kr-edit-relation-studio',
					'title' => '用关系图工坊编辑',
					'href'  => admin_url( 'admin.php?page=kiseki-relation-studio' ),
				)
			);
		}
	}

	public function register_cpt_meta_boxes(): void {
		if ( ! kiseki_relation_user_can_manage() ) {
			return;
		}
		$screens = array_values(
			array_filter(
				array( 'dt_team', 'org', 'region' ),
				'post_type_exists'
			)
		);
		if ( empty( $screens ) ) {
			return;
		}
		add_meta_box(
			'kiseki-relation-cpt-box',
			'塞姆利亚导力关系图谱 · 关联节点与关系维护',
			array( $this, 'render_cpt_meta_box' ),
			$screens,
			'normal',
			'high'
		);
	}

	public function render_cpt_meta_box(): void {
		echo '<div id="kiseki-relation-metabox-root"></div>';
	}

	public function enqueue_admin_assets( string $hook_suffix ): void {
		if ( ! kiseki_relation_user_can_manage() ) {
			return;
		}

		$is_rel_studio  = ( 'toplevel_page_kiseki-relation-studio' === $hook_suffix );
		$is_hist_studio = str_ends_with( $hook_suffix, '_page_kiseki-history-studio' );
		$is_post_ed     = in_array( $hook_suffix, array( 'post.php', 'post-new.php' ), true );

		if ( ! $is_rel_studio && ! $is_hist_studio && ! $is_post_ed ) {
			return;
		}

		if ( $is_post_ed ) {
			$screen = get_current_screen();
			if ( ! $screen || ! in_array( $screen->post_type, array( 'dt_team', 'org', 'region' ), true ) ) {
				return;
			}
		}

		wp_enqueue_media();

		$css_ver = file_exists( KISEKI_RELATION_PLUGIN_DIR . 'assets/admin.css' )
			? KISEKI_RELATION_VERSION . '.' . (string) filemtime( KISEKI_RELATION_PLUGIN_DIR . 'assets/admin.css' )
			: KISEKI_RELATION_VERSION;
		$js_ver  = file_exists( KISEKI_RELATION_PLUGIN_DIR . 'assets/admin.js' )
			? KISEKI_RELATION_VERSION . '.' . (string) filemtime( KISEKI_RELATION_PLUGIN_DIR . 'assets/admin.js' )
			: KISEKI_RELATION_VERSION;

		wp_enqueue_style(
			'kiseki-relation-admin',
			KISEKI_RELATION_PLUGIN_URL . 'assets/admin.css',
			array(),
			$css_ver
		);

		if ( $is_hist_studio && file_exists( KISEKI_RELATION_PLUGIN_DIR . 'assets/history-viewer.css' ) ) {
			$hcss_ver = KISEKI_RELATION_VERSION . '.' . (string) filemtime( KISEKI_RELATION_PLUGIN_DIR . 'assets/history-viewer.css' );
			wp_enqueue_style(
				'kiseki-history-viewer-preview',
				KISEKI_RELATION_PLUGIN_URL . 'assets/history-viewer.css',
				array( 'kiseki-relation-admin' ),
				$hcss_ver
			);
		}

		wp_enqueue_script(
			'kiseki-relation-admin',
			KISEKI_RELATION_PLUGIN_URL . 'assets/admin.js',
			array(),
			$js_ver,
			true
		);

		$user         = wp_get_current_user();
		$display_name = ( $user && ! empty( trim( (string) $user->display_name ) ) )
			? wp_strip_all_tags( (string) $user->display_name )
			: 'Editor';

		$boot = array(
			'restUrl'            => esc_url_raw( rest_url( 'kiseki-relation/v1' ) ),
			'historyRestUrl'     => esc_url_raw( rest_url( 'kiseki-relation/v1/history' ) ),
			'nonce'              => wp_create_nonce( 'wp_rest' ),
			'currentUser'        => $display_name,
			'userRoles'          => $user ? array_values( (array) $user->roles ) : array(),
			'frontendPreviewUrl' => esc_url_raw( home_url( '/relations/' ) ),
			'frontendHistoryUrl' => esc_url_raw( home_url( '/history/' ) ),
			'relationStudioUrl'  => esc_url_raw( admin_url( 'admin.php?page=kiseki-relation-studio' ) ),
			'historyStudioUrl'   => esc_url_raw( admin_url( 'admin.php?page=kiseki-history-studio' ) ),
			'studioPage'         => $is_hist_studio ? 'history' : 'relation',
		);

		if ( $is_post_ed ) {
			global $post;
			if ( $post instanceof WP_Post ) {
				$is_auto_draft       = ( 'auto-draft' === $post->post_status );
				$thumb               = get_the_post_thumbnail_url( $post->ID, 'thumbnail' );
				$clean_title         = $is_auto_draft
					? ''
					: wp_strip_all_tags( html_entity_decode( get_the_title( $post->ID ), ENT_QUOTES, 'UTF-8' ) );
				$clean_permalink     = $is_auto_draft
					? ''
					: esc_url_raw( (string) get_permalink( $post->ID ), array( 'http', 'https' ) );
				$boot['postContext'] = array(
					'postId'     => (int) $post->ID,
					'postTitle'  => $clean_title,
					'postType'   => sanitize_key( (string) $post->post_type ),
					'postStatus' => sanitize_key( (string) $post->post_status ),
					'permalink'  => $clean_permalink,
					'avatarUrl'  => $thumb ? esc_url_raw( (string) $thumb, array( 'http', 'https' ) ) : '',
				);
			}
		}

		wp_add_inline_script(
			'kiseki-relation-admin',
			'window.KisekiRelationAdminBoot = ' . wp_json_encode(
				$boot,
				JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT
			) . ';',
			'before'
		);
	}

	private function enqueue_viewer_assets(): void {
		if ( $this->viewer_enqueued ) {
			return;
		}
		$this->viewer_enqueued = true;

		$css_ver = file_exists( KISEKI_RELATION_PLUGIN_DIR . 'assets/viewer.css' )
			? KISEKI_RELATION_VERSION . '.' . (string) filemtime( KISEKI_RELATION_PLUGIN_DIR . 'assets/viewer.css' )
			: KISEKI_RELATION_VERSION;
		$js_ver  = file_exists( KISEKI_RELATION_PLUGIN_DIR . 'assets/viewer.js' )
			? KISEKI_RELATION_VERSION . '.' . (string) filemtime( KISEKI_RELATION_PLUGIN_DIR . 'assets/viewer.js' )
			: KISEKI_RELATION_VERSION;

		wp_enqueue_style(
			'kiseki-relation-viewer',
			KISEKI_RELATION_PLUGIN_URL . 'assets/viewer.css',
			array(),
			$css_ver
		);

		wp_enqueue_script(
			'kiseki-relation-viewer',
			KISEKI_RELATION_PLUGIN_URL . 'assets/viewer.js',
			array(),
			$js_ver,
			true
		);
	}

	private function enqueue_history_viewer_assets(): void {
		if ( $this->history_viewer_enqueued ) {
			return;
		}
		$this->history_viewer_enqueued = true;

		$css_ver = file_exists( KISEKI_RELATION_PLUGIN_DIR . 'assets/history-viewer.css' )
			? KISEKI_RELATION_VERSION . '.' . (string) filemtime( KISEKI_RELATION_PLUGIN_DIR . 'assets/history-viewer.css' )
			: KISEKI_RELATION_VERSION;
		$js_ver  = file_exists( KISEKI_RELATION_PLUGIN_DIR . 'assets/history-viewer.js' )
			? KISEKI_RELATION_VERSION . '.' . (string) filemtime( KISEKI_RELATION_PLUGIN_DIR . 'assets/history-viewer.js' )
			: KISEKI_RELATION_VERSION;

		wp_enqueue_style(
			'kiseki-history-viewer',
			KISEKI_RELATION_PLUGIN_URL . 'assets/history-viewer.css',
			array(),
			$css_ver
		);

		wp_enqueue_script(
			'kiseki-history-viewer',
			KISEKI_RELATION_PLUGIN_URL . 'assets/history-viewer.js',
			array(),
			$js_ver,
			true
		);
	}

	/**
	 * Shortcode:
	 * [kiseki_relation mode="full" default_arc="kuro" default_tier="supporting" default_view="3d" focus="" focus_post_id="" height="82vh" full_url="/relations/" history_url="/history/"]
	 */
	public function render_shortcode( $atts = array() ): string {
		$atts = shortcode_atts(
			array(
				'mode'          => 'full',
				'default_arc'   => 'kuro',
				'default_tier'  => 'supporting',
				'default_view'  => '3d',
				'focus'         => '',
				'focus_post_id' => '',
				'height'        => '82vh',
				'full_url'      => '/relations/',
				'history_url'   => '/history/',
			),
			$atts,
			'kiseki_relation'
		);

		try {
			$manifest = $this->store->get_manifest();
		} catch ( Throwable $e ) {
			error_log( '[kiseki-archive] render_shortcode get_manifest fallback: ' . $e->getMessage() );
			$manifest = array(
				'fileUrl' => $this->store->format_public_url( KISEKI_RELATION_PLUGIN_URL . 'seed/zemuria.seed.json' ),
			);
		}
		$this->enqueue_viewer_assets();

		$raw_full_url    = (string) $atts['full_url'];
		$resolved_full   = preg_match( '#^https?://#i', $raw_full_url ) ? $raw_full_url : home_url( $raw_full_url );
		$raw_hist_url    = (string) $atts['history_url'];
		$resolved_hist   = preg_match( '#^https?://#i', $raw_hist_url ) ? $raw_hist_url : home_url( $raw_hist_url );

		$cfg = array(
			'dataUrl'          => esc_url_raw( (string) $manifest['fileUrl'], array( 'http', 'https' ) ),
			'mode'             => 'mini' === $atts['mode'] ? 'mini' : 'full',
			'defaultArc'       => sanitize_text_field( (string) $atts['default_arc'] ),
			'defaultTier'      => in_array( $atts['default_tier'], array( 'core', 'supporting', 'minor' ), true ) ? $atts['default_tier'] : 'supporting',
			'defaultView'      => '2d' === $atts['default_view'] ? '2d' : '3d',
			'height'           => sanitize_text_field( (string) $atts['height'] ),
			'fullGraphPageUrl' => esc_url_raw( $resolved_full, array( 'http', 'https' ) ),
			'historyPageUrl'   => esc_url_raw( $resolved_hist, array( 'http', 'https' ) ),
		);

		if ( ! empty( $atts['focus'] ) ) {
			$cfg['focusNodeId'] = sanitize_text_field( (string) $atts['focus'] );
		}

		if ( 'current' === $atts['focus_post_id'] && get_the_ID() ) {
			$cfg['focusWpPostId'] = (int) get_the_ID();
		} elseif ( is_numeric( $atts['focus_post_id'] ) ) {
			$cfg['focusWpPostId'] = (int) $atts['focus_post_id'];
		}

		if ( is_user_logged_in() && kiseki_relation_user_can_manage() ) {
			$cfg['adminStudioUrl'] = esc_url_raw( admin_url( 'admin.php?page=kiseki-relation-studio' ), array( 'http', 'https' ) );
		}

		$json_attr = esc_attr( (string) wp_json_encode( $cfg, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES ) );
		return sprintf(
			'<div class="kiseki-relation-mount alignwide" data-config="%s" style="width:100%%;min-height:420px;"></div>',
			$json_attr
		);
	}

	/**
	 * Shortcode:
	 * [kiseki_history mode="full" default_view="stream" default_density="all" era="" region="" game="" entity="" limit="0" full_url="/history/" relations_url="/relations/"]
	 */
	public function render_history_shortcode( $atts = array() ): string {
		$atts = shortcode_atts(
			array(
				'mode'            => 'full',
				'default_view'    => 'stream',
				'default_density' => 'all',
				'era'             => '',
				'region'          => '',
				'game'            => '',
				'entity'          => '',
				'limit'           => '0',
				'full_url'        => '/history/',
				'relations_url'   => '/relations/',
			),
			$atts,
			'kiseki_history'
		);

		try {
			$hist_manifest = $this->history_store->get_manifest();
		} catch ( Throwable $e ) {
			error_log( '[kiseki-archive] render_history_shortcode history manifest fallback: ' . $e->getMessage() );
			$hist_manifest = array(
				'fileUrl' => $this->history_store->format_public_url( KISEKI_RELATION_PLUGIN_URL . 'seed/history.seed.json' ),
			);
		}
		try {
			$rel_manifest = $this->store->get_manifest();
		} catch ( Throwable $e ) {
			$rel_manifest = array(
				'fileUrl' => $this->store->format_public_url( KISEKI_RELATION_PLUGIN_URL . 'seed/zemuria.seed.json' ),
			);
		}

		$this->enqueue_history_viewer_assets();

		$mode          = 'compact' === $atts['mode'] ? 'compact' : 'full';
		$raw_full_url  = (string) $atts['full_url'];
		$resolved_full = preg_match( '#^https?://#i', $raw_full_url ) ? $raw_full_url : home_url( $raw_full_url );
		$raw_rel_url   = (string) $atts['relations_url'];
		$resolved_rel  = preg_match( '#^https?://#i', $raw_rel_url ) ? $raw_rel_url : home_url( $raw_rel_url );

		$cfg = array(
			'historyDataUrl'      => esc_url_raw( (string) $hist_manifest['fileUrl'], array( 'http', 'https' ) ),
			'historyFallbackUrl'  => esc_url_raw( rest_url( 'kiseki-relation/v1/history' ), array( 'http', 'https' ) ),
			'relationDataUrl'     => esc_url_raw( (string) $rel_manifest['fileUrl'], array( 'http', 'https' ) ),
			'relationFallbackUrl' => esc_url_raw( rest_url( 'kiseki-relation/v1/graph' ), array( 'http', 'https' ) ),
			'mode'                => $mode,
			'defaultView'        => 'parallel' === $atts['default_view'] ? 'parallel' : 'stream',
			'defaultDensity'     => 'milestones' === $atts['default_density'] ? 'milestones' : 'all',
			'fullHistoryPageUrl' => esc_url_raw( $resolved_full, array( 'http', 'https' ) ),
			'relationsPageUrl'   => esc_url_raw( $resolved_rel, array( 'http', 'https' ) ),
		);

		if ( '' !== trim( (string) $atts['era'] ) ) {
			$cfg['defaultEra'] = sanitize_key( (string) $atts['era'] );
		}
		if ( '' !== trim( (string) $atts['region'] ) ) {
			$cfg['defaultRegion'] = sanitize_key( (string) $atts['region'] );
		}
		if ( '' !== trim( (string) $atts['game'] ) ) {
			$cfg['defaultGame'] = sanitize_key( (string) $atts['game'] );
		}
		if ( 'current' === $atts['entity'] && get_the_ID() ) {
			$cfg['focusWpPostId'] = (int) get_the_ID();
		} elseif ( '' !== trim( (string) $atts['entity'] ) ) {
			$cfg['focusEntityId'] = sanitize_text_field( (string) $atts['entity'] );
		}
		if ( is_numeric( $atts['limit'] ) && (int) $atts['limit'] > 0 ) {
			$cfg['limit'] = (int) $atts['limit'];
		}
		if ( is_user_logged_in() && kiseki_relation_user_can_manage() ) {
			$cfg['adminStudioUrl'] = esc_url_raw( admin_url( 'admin.php?page=kiseki-history-studio' ), array( 'http', 'https' ) );
		}

		$json_attr = esc_attr( (string) wp_json_encode( $cfg, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES ) );
		$ssr_html  = ( 'full' === $mode ) ? $this->history_store->get_ssr_html() : '';

		return sprintf(
			'<div class="kiseki-history-mount alignwide" data-config="%s">%s</div>',
			$json_attr,
			$ssr_html
		);
	}

	/**
	 * Registers Gutenberg Blocks:
	 * - kiseki/relation-graph
	 * - kiseki/history-chronicle
	 */
	public function register_gutenberg_block(): void {
		if ( ! function_exists( 'register_block_type' ) ) {
			return;
		}

		wp_register_script(
			'kiseki-relation-block-editor',
			false,
			array( 'wp-blocks', 'wp-element', 'wp-components', 'wp-block-editor' ),
			KISEKI_RELATION_VERSION,
			true
		);

		$editor_js = <<<'JS'
(function(wp) {
	if (!wp || !wp.blocks) return;
	var el = wp.element.createElement;
	var InspectorControls = wp.blockEditor.InspectorControls;
	var PanelBody = wp.components.PanelBody;
	var SelectControl = wp.components.SelectControl;
	var TextControl = wp.components.TextControl;

	wp.blocks.registerBlockType('kiseki/relation-graph', {
		title: '轨迹人物势力关系图 (Kiseki Graph)',
		icon: 'networking',
		category: 'widgets',
		attributes: {
			mode: { type: 'string', default: 'full' },
			default_arc: { type: 'string', default: 'kuro' },
			default_tier: { type: 'string', default: 'supporting' },
			default_view: { type: 'string', default: '3d' },
			focus: { type: 'string', default: '' },
			height: { type: 'string', default: '82vh' }
		},
		edit: function(props) {
			var a = props.attributes;
			return [
				el(InspectorControls, { key: 'ins' },
					el(PanelBody, { title: '关系图展示设置', initialOpen: true },
						el(SelectControl, {
							label: '展示模式',
							value: a.mode,
							options: [
								{ label: '完整交互图谱 (Full)', value: 'full' },
								{ label: '单角色精简卡片 (Mini)', value: 'mini' }
							],
							onChange: function(v) { props.setAttributes({ mode: v }); }
						}),
						el(SelectControl, {
							label: '默认作品层',
							value: a.default_arc,
							options: [
								{ label: '界之轨迹 (kai)', value: 'kai' },
								{ label: '黎之轨迹II (kuro2)', value: 'kuro2' },
								{ label: '黎之轨迹 (kuro)', value: 'kuro' },
								{ label: '闪/创之轨迹 (sen)', value: 'sen' },
								{ label: '零/碧之轨迹 (zero_ao)', value: 'zero_ao' },
								{ label: '空之轨迹 (sora)', value: 'sora' },
								{ label: '全系列总览 (all)', value: 'all' }
							],
							onChange: function(v) { props.setAttributes({ default_arc: v }); }
						}),
						el(SelectControl, {
							label: '默认角色精简度',
							value: a.default_tier,
							options: [
								{ label: '★ 核心主线 (core)', value: 'core' },
								{ label: '★★ 重要配角 (supporting)', value: 'supporting' },
								{ label: '★★★ 全量登场 (minor)', value: 'minor' }
							],
							onChange: function(v) { props.setAttributes({ default_tier: v }); }
						}),
						el(SelectControl, {
							label: '默认视图引擎',
							value: a.default_view,
							options: [
								{ label: '3D 星盘视图', value: '3d' },
								{ label: '2D 战术导力图', value: '2d' }
							],
							onChange: function(v) { props.setAttributes({ default_view: v }); }
						}),
						el(TextControl, {
							label: '默认聚焦节点 ID（可选，如 van-arkride）',
							value: a.focus,
							onChange: function(v) { props.setAttributes({ focus: v }); }
						}),
						el(TextControl, {
							label: '画布高度（如 82vh 或 520px）',
							value: a.height,
							onChange: function(v) { props.setAttributes({ height: v }); }
						})
					)
				),
				el('div', {
					key: 'preview',
					style: {
						padding: '24px',
						borderRadius: '12px',
						background: '#060913',
						color: '#38bdf8',
						border: '1px solid rgba(56,189,248,0.4)',
						textAlign: 'center'
					}
				}, '🌌 塞姆利亚导力关系图谱区块 · 模式: ' + a.mode + ' · 默认作品层: ' + a.default_arc + ' (' + a.default_view.toUpperCase() + ')')
			];
		},
		save: function() { return null; }
	});

	wp.blocks.registerBlockType('kiseki/history-chronicle', {
		title: '塞姆利亚大陆编年史 (Kiseki Chronicle)',
		icon: 'backup',
		category: 'widgets',
		attributes: {
			mode: { type: 'string', default: 'full' },
			default_view: { type: 'string', default: 'stream' },
			default_density: { type: 'string', default: 'all' },
			region: { type: 'string', default: '' },
			entity: { type: 'string', default: '' },
			limit: { type: 'string', default: '0' }
		},
		edit: function(props) {
			var a = props.attributes;
			return [
				el(InspectorControls, { key: 'ins' },
					el(PanelBody, { title: '大陆编年史展示设置', initialOpen: true },
						el(SelectControl, {
							label: '展示模式',
							value: a.mode,
							options: [
								{ label: '完整大陆编年史 (Full)', value: 'full' },
								{ label: '百科精简时间线 (Compact)', value: 'compact' }
							],
							onChange: function(v) { props.setAttributes({ mode: v }); }
						}),
						el(SelectControl, {
							label: '默认视图',
							value: a.default_view,
							options: [
								{ label: '编年通史流 (Stream)', value: 'stream' },
								{ label: '列国并行对照 (Parallel)', value: 'parallel' }
							],
							onChange: function(v) { props.setAttributes({ default_view: v }); }
						}),
						el(SelectControl, {
							label: '默认密度',
							value: a.default_density,
							options: [
								{ label: '全量事件 (All)', value: 'all' },
								{ label: '★ 核心大事记 (Milestones)', value: 'milestones' }
							],
							onChange: function(v) { props.setAttributes({ default_density: v }); }
						}),
						el(TextControl, {
							label: '限定实体 ID（或填 current 自动匹配当前词条）',
							value: a.entity,
							onChange: function(v) { props.setAttributes({ entity: v }); }
						}),
						el(TextControl, {
							label: '精简模式条数上限（0 为不限）',
							value: a.limit,
							onChange: function(v) { props.setAttributes({ limit: v }); }
						})
					)
				),
				el('div', {
					key: 'preview',
					style: {
						padding: '24px',
						borderRadius: '12px',
						background: '#0b1120',
						color: '#fbbf24',
						border: '1px solid rgba(251,191,36,0.4)',
						textAlign: 'center'
					}
				}, '📜 塞姆利亚大陆编年史区块 · 模式: ' + a.mode + ' · 视图: ' + a.default_view + ' · 密度: ' + a.default_density)
			];
		},
		save: function() { return null; }
	});
})(window.wp);
JS;

		wp_add_inline_script( 'kiseki-relation-block-editor', $editor_js );

		register_block_type(
			'kiseki/relation-graph',
			array(
				'editor_script'   => 'kiseki-relation-block-editor',
				'render_callback' => array( $this, 'render_shortcode' ),
				'attributes'      => array(
					'mode'         => array( 'type' => 'string', 'default' => 'full' ),
					'default_arc'  => array( 'type' => 'string', 'default' => 'kuro' ),
					'default_tier' => array( 'type' => 'string', 'default' => 'supporting' ),
					'default_view' => array( 'type' => 'string', 'default' => '3d' ),
					'focus'        => array( 'type' => 'string', 'default' => '' ),
					'height'       => array( 'type' => 'string', 'default' => '82vh' ),
				),
			)
		);

		register_block_type(
			'kiseki/history-chronicle',
			array(
				'editor_script'   => 'kiseki-relation-block-editor',
				'render_callback' => array( $this, 'render_history_shortcode' ),
				'attributes'      => array(
					'mode'            => array( 'type' => 'string', 'default' => 'full' ),
					'default_view'    => array( 'type' => 'string', 'default' => 'stream' ),
					'default_density' => array( 'type' => 'string', 'default' => 'all' ),
					'region'          => array( 'type' => 'string', 'default' => '' ),
					'entity'          => array( 'type' => 'string', 'default' => '' ),
					'limit'           => array( 'type' => 'string', 'default' => '0' ),
				),
			)
		);
	}
}
