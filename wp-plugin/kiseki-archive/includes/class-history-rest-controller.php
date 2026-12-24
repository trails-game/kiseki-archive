<?php
/**
 * WP REST API Controller for the Zemuria Continental Chronicle (大陆编年史).
 * All /history/admin/* endpoints grant full access to both Editor and Administrator roles.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Kiseki_History_Rest_Controller {

	private const NAMESPACE = 'kiseki-relation/v1';

	private Kiseki_History_Json_Store $history_store;
	private Kiseki_Relation_Json_Store $relation_store;

	public function __construct(
		Kiseki_History_Json_Store $history_store,
		Kiseki_Relation_Json_Store $relation_store
	) {
		$this->history_store  = $history_store;
		$this->relation_store = $relation_store;
	}

	public function register_hooks(): void {
		add_action( 'rest_api_init', array( $this, 'register_routes' ) );
	}

	public function register_routes(): void {
		register_rest_route(
			self::NAMESPACE,
			'/history',
			array(
				'methods'             => WP_REST_Server::READABLE,
				'callback'            => array( $this, 'get_public_history' ),
				'permission_callback' => '__return_true',
			)
		);

		register_rest_route(
			self::NAMESPACE,
			'/history/admin/state',
			array(
				'methods'             => WP_REST_Server::READABLE,
				'callback'            => array( $this, 'get_admin_state' ),
				'permission_callback' => 'kiseki_relation_user_can_manage',
			)
		);

		register_rest_route(
			self::NAMESPACE,
			'/history/admin/patch',
			array(
				'methods'             => WP_REST_Server::CREATABLE,
				'callback'            => array( $this, 'post_admin_patch' ),
				'permission_callback' => 'kiseki_relation_user_can_manage',
			)
		);

		register_rest_route(
			self::NAMESPACE,
			'/history/admin/import',
			array(
				'methods'             => WP_REST_Server::CREATABLE,
				'callback'            => array( $this, 'post_admin_import' ),
				'permission_callback' => 'kiseki_relation_user_can_manage',
			)
		);

		register_rest_route(
			self::NAMESPACE,
			'/history/admin/restore',
			array(
				'methods'             => WP_REST_Server::CREATABLE,
				'callback'            => array( $this, 'post_admin_restore' ),
				'permission_callback' => 'kiseki_relation_user_can_manage',
			)
		);
	}

	public function get_public_history(): WP_REST_Response {
		try {
			$manifest = $this->history_store->get_manifest();
			$file_url = isset( $manifest['fileUrl'] ) ? esc_url_raw( (string) $manifest['fileUrl'], array( 'http', 'https' ) ) : '';
		} catch ( Throwable $e ) {
			error_log( '[kiseki-archive] get_public_history fallback: ' . $e->getMessage() );
			$file_url = esc_url_raw( $this->history_store->format_public_url( KISEKI_RELATION_PLUGIN_URL . 'seed/history.seed.json' ), array( 'http', 'https' ) );
		}
		if ( '' === $file_url ) {
			return new WP_REST_Response( array( 'message' => '编年史数据暂时不可用。' ), 500 );
		}
		$response = new WP_REST_Response( null, 302 );
		$response->header( 'Location', $file_url );
		$response->header( 'Cache-Control', 'public, max-age=60' );
		return $response;
	}

	private function load_entities_catalog(): array {
		try {
			$rel_dataset = $this->relation_store->read_dataset();
		} catch ( Throwable $e ) {
			return array();
		}
		$entities_catalog = array();
		foreach ( ( $rel_dataset['entities'] ?? array() ) as $ent ) {
			if ( ! is_array( $ent ) || empty( $ent['id'] ) ) {
				continue;
			}
			$entities_catalog[] = array(
				'id'               => (string) $ent['id'],
				'canonicalName'    => (string) ( $ent['canonicalName'] ?? $ent['id'] ),
				'nameEn'           => isset( $ent['nameEn'] ) ? (string) $ent['nameEn'] : '',
				'entityType'       => (string) ( $ent['entityType'] ?? 'character' ),
				'defaultTitle'     => isset( $ent['defaultTitle'] ) ? (string) $ent['defaultTitle'] : '',
				'defaultAvatarUrl' => isset( $ent['defaultAvatarUrl'] ) ? (string) $ent['defaultAvatarUrl'] : '',
				'wikiUrl'          => isset( $ent['wikiUrl'] ) ? (string) $ent['wikiUrl'] : '',
				'wpPostId'         => isset( $ent['wpPostId'] ) ? (int) $ent['wpPostId'] : null,
				'nationId'         => isset( $ent['nationId'] ) ? (string) $ent['nationId'] : '',
				'aliases'          => isset( $ent['aliases'] ) && is_array( $ent['aliases'] ) ? array_values( $ent['aliases'] ) : array(),
				'arcs'             => isset( $ent['arcs'] ) && is_array( $ent['arcs'] ) ? array_values( $ent['arcs'] ) : array(),
				'bio'              => isset( $ent['bio'] ) ? (string) $ent['bio'] : '',
			);
		}
		return $entities_catalog;
	}

	private function resolve_entity_post_ids( array $entity_ids ): array {
		if ( empty( $entity_ids ) ) {
			return array();
		}
		$wanted = array_flip( array_values( array_unique( array_map( 'strval', $entity_ids ) ) ) );
		$posts  = array();
		foreach ( $this->load_entities_catalog() as $ent ) {
			if ( isset( $wanted[ $ent['id'] ] ) && ! empty( $ent['wpPostId'] ) ) {
				$posts[] = (int) $ent['wpPostId'];
			}
		}
		return array_values( array_unique( $posts ) );
	}

	/**
	 * Corrupt-resilient state loader (H6): even if history.master.json is damaged,
	 * still returns HTTP 200 with backups so Studio can immediately restore a healthy backup.
	 */
	public function get_admin_state(): WP_REST_Response {
		$dataset       = null;
		$corrupt_error = null;
		try {
			$dataset = $this->history_store->read_dataset();
		} catch ( Throwable $e ) {
			error_log( '[kiseki-archive] get_history_admin_state dataset error: ' . $e->getMessage() );
			$corrupt_error = $e->getMessage();
		}

		$manifest = null;
		try {
			$manifest = $this->history_store->get_manifest();
		} catch ( Throwable $e ) {
			$manifest = null;
		}

		return new WP_REST_Response(
			array(
				'dataset'         => $dataset,
				'corruptError'    => $corrupt_error,
				'manifest'        => $manifest,
				'backups'         => $this->history_store->list_backups(),
				'entitiesCatalog' => $this->load_entities_catalog(),
			),
			200
		);
	}

	private function resolve_actor(): array {
		$user         = wp_get_current_user();
		$user_id      = ( $user && $user->ID ) ? (int) $user->ID : 0;
		$display_name = ( $user && ! empty( trim( (string) $user->display_name ) ) )
			? wp_strip_all_tags( trim( (string) $user->display_name ) )
			: 'Editor';

		return array(
			'userId'      => $user_id,
			'displayName' => $display_name,
		);
	}

	private function extract_base_version( array $params, bool $required = true ): ?int {
		if ( ! isset( $params['baseVersion'] ) || null === $params['baseVersion'] || '' === $params['baseVersion'] ) {
			if ( $required ) {
				throw new InvalidArgumentException( '缺少必需的乐观锁参数 baseVersion，请刷新页面后重试。' );
			}
			return null;
		}
		if ( ! is_numeric( $params['baseVersion'] ) || (int) $params['baseVersion'] < 1 ) {
			throw new InvalidArgumentException( '非法的 baseVersion 参数。' );
		}
		return (int) $params['baseVersion'];
	}

	public function post_admin_patch( WP_REST_Request $request ): WP_REST_Response {
		$params = $request->get_json_params();
		if ( ! is_array( $params ) ) {
			$params = array();
		}
		$action  = isset( $params['action'] ) ? sanitize_key( (string) $params['action'] ) : '';
		$summary = isset( $params['summary'] ) ? sanitize_text_field( (string) $params['summary'] ) : $action;
		$actor   = $this->resolve_actor();

		try {
			$base_version    = $this->extract_base_version( $params, true );
			$touched_ent_ids = array();

			$result = $this->history_store->mutate_and_publish(
				function ( array $dataset ) use ( $action, $params, &$touched_ent_ids ): array {
					switch ( $action ) {
						case 'upsert_event':
							if ( ! isset( $params['event'] ) || ! is_array( $params['event'] ) ) {
								throw new InvalidArgumentException( '事件数据不完整。' );
							}
							$ev    = $this->sanitize_event( $params['event'] );
							$found = false;
							foreach ( $ev['entityIds'] as $eid ) {
								$touched_ent_ids[] = $eid;
							}
							foreach ( $dataset['events'] as $idx => $existing ) {
								if ( ( $existing['id'] ?? '' ) === $ev['id'] ) {
									foreach ( ( $existing['entityIds'] ?? array() ) as $eid ) {
										$touched_ent_ids[] = (string) $eid;
									}
									$dataset['events'][ $idx ] = $ev;
									$found                     = true;
									break;
								}
							}
							if ( ! $found ) {
								$dataset['events'][] = $ev;
							}
							break;

						case 'delete_event':
							$eid    = $this->sanitize_slug_id( $params['eventId'] ?? '', 'eventId' );
							$before = count( $dataset['events'] );
							$kept   = array();
							foreach ( $dataset['events'] as $e ) {
								if ( ( $e['id'] ?? '' ) === $eid ) {
									foreach ( ( $e['entityIds'] ?? array() ) as $ent_id ) {
										$touched_ent_ids[] = (string) $ent_id;
									}
									continue;
								}
								$kept[] = $e;
							}
							if ( count( $kept ) === $before ) {
								throw new InvalidArgumentException( '未找到要删除的事件：' . $eid );
							}
							$dataset['events'] = $kept;
							break;

						case 'batch_upsert_events':
							$incoming = isset( $params['events'] ) && is_array( $params['events'] ) ? $params['events'] : array();
							if ( empty( $incoming ) ) {
								throw new InvalidArgumentException( '批量保存事件列表为空。' );
							}
							if ( count( $incoming ) > 2000 ) {
								throw new InvalidArgumentException( '单次批量保存事件数量超过 2000 条安全上限。' );
							}
							$idx_map = array();
							foreach ( $dataset['events'] as $idx => $existing ) {
								if ( ! empty( $existing['id'] ) ) {
									$idx_map[ (string) $existing['id'] ] = $idx;
								}
							}
							foreach ( $incoming as $raw_ev ) {
								if ( ! is_array( $raw_ev ) ) {
									throw new InvalidArgumentException( '批量事件包含非对象项。' );
								}
								$ev = $this->sanitize_event( $raw_ev );
								foreach ( $ev['entityIds'] as $ent_id ) {
									$touched_ent_ids[] = $ent_id;
								}
								if ( isset( $idx_map[ $ev['id'] ] ) ) {
									$prev = $dataset['events'][ $idx_map[ $ev['id'] ] ];
									foreach ( ( $prev['entityIds'] ?? array() ) as $ent_id ) {
										$touched_ent_ids[] = (string) $ent_id;
									}
									$dataset['events'][ $idx_map[ $ev['id'] ] ] = $ev;
								} else {
									$idx_map[ $ev['id'] ] = count( $dataset['events'] );
									$dataset['events'][]  = $ev;
								}
							}
							break;

						case 'batch_delete_events':
							$ids = isset( $params['eventIds'] ) && is_array( $params['eventIds'] ) ? $params['eventIds'] : array();
							if ( empty( $ids ) ) {
								throw new InvalidArgumentException( '批量删除列表为空。' );
							}
							$del_set = array();
							foreach ( $ids as $raw_id ) {
								$del_set[ $this->sanitize_slug_id( $raw_id, 'eventId' ) ] = true;
							}
							$before = count( $dataset['events'] );
							$kept   = array();
							foreach ( $dataset['events'] as $e ) {
								if ( isset( $del_set[ (string) ( $e['id'] ?? '' ) ] ) ) {
									foreach ( ( $e['entityIds'] ?? array() ) as $ent_id ) {
										$touched_ent_ids[] = (string) $ent_id;
									}
									continue;
								}
								$kept[] = $e;
							}
							if ( count( $kept ) === $before ) {
								throw new InvalidArgumentException( '未找到任何待删除的目标事件。' );
							}
							$dataset['events'] = $kept;
							break;

						case 'upsert_game':
							if ( ! isset( $params['game'] ) || ! is_array( $params['game'] ) ) {
								throw new InvalidArgumentException( '作品节点数据不完整。' );
							}
							$game  = $this->sanitize_game( $params['game'] );
							$found = false;
							foreach ( $dataset['games'] as $idx => $existing ) {
								if ( ( $existing['id'] ?? '' ) === $game['id'] ) {
									$dataset['games'][ $idx ] = $game;
									$found                    = true;
									break;
								}
							}
							if ( ! $found ) {
								$dataset['games'][] = $game;
							}
							break;

						case 'delete_game':
							$gid    = $this->sanitize_slug_id( $params['gameId'] ?? '', 'gameId' );
							$before = count( $dataset['games'] );
							$dataset['games'] = array_values(
								array_filter(
									$dataset['games'],
									static fn( array $g ): bool => ( $g['id'] ?? '' ) !== $gid
								)
							);
							if ( count( $dataset['games'] ) === $before ) {
								throw new InvalidArgumentException( '未找到要删除的作品节点：' . $gid );
							}
							foreach ( $dataset['events'] as $idx => $ev ) {
								if ( ( $ev['gameId'] ?? '' ) === $gid ) {
									unset( $dataset['events'][ $idx ]['gameId'] );
								}
							}
							break;

						case 'republish':
							break;

						default:
							throw new InvalidArgumentException( '未知的编年史操作类型：' . $action );
					}
					return $dataset;
				},
				$actor,
				$base_version,
				$summary,
				$this->resolve_entity_post_ids( $touched_ent_ids )
			);

			return new WP_REST_Response( $result, 200 );
		} catch ( Kiseki_Relation_Conflict_Exception $e ) {
			return new WP_REST_Response(
				array(
					'code'           => 'version_conflict',
					'message'        => $e->getMessage(),
					'currentVersion' => $e->getCode(),
				),
				409
			);
		} catch ( InvalidArgumentException $e ) {
			return new WP_REST_Response( array( 'message' => $e->getMessage() ), 400 );
		} catch ( Throwable $e ) {
			error_log( '[kiseki-archive] post_history_admin_patch error: ' . $e->getMessage() );
			return new WP_REST_Response( array( 'message' => '保存编年史变更时发生服务器内部错误，请查看服务端日志。' ), 500 );
		}
	}

	public function post_admin_import( WP_REST_Request $request ): WP_REST_Response {
		$params = $request->get_json_params();
		if ( ! is_array( $params ) ) {
			$params = array();
		}
		$mode       = ( $params['mode'] ?? 'merge' ) === 'replace' ? 'replace' : 'merge';
		$raw_format = strtolower( trim( (string) ( $params['format'] ?? 'json' ) ) );
		$content    = (string) ( $params['content'] ?? '' );
		$actor      = $this->resolve_actor();
		$summary    = isset( $params['summary'] ) && '' !== trim( (string) $params['summary'] )
			? sanitize_text_field( (string) $params['summary'] )
			: sprintf( '编年史导入 (%s / %s)', strtoupper( $raw_format ), $mode );

		try {
			if ( ! in_array( $raw_format, array( 'json', 'csv', 'elementor_db' ), true ) ) {
				throw new InvalidArgumentException( '不支持的导入格式：' . $raw_format );
			}
			if ( 'elementor_db' !== $raw_format ) {
				if ( '' === trim( $content ) ) {
					throw new InvalidArgumentException( '导入内容不能为空。' );
				}
				if ( strlen( $content ) > 15 * 1024 * 1024 ) {
					throw new InvalidArgumentException( '导入内容体积超过 15MB 安全限制。' );
				}
			}
			$base_version = $this->extract_base_version( $params, true );

			$result = $this->history_store->mutate_and_publish(
				function ( array $dataset ) use ( $mode, $raw_format, $content, $params ): array {
					if ( 'json' === $raw_format ) {
						return $this->apply_json_import( $dataset, $content, $mode );
					}
					if ( 'csv' === $raw_format ) {
						return $this->apply_csv_import( $dataset, $content, $mode );
					}
					$template_ids = isset( $params['templateIds'] ) && is_array( $params['templateIds'] )
						? array_map( 'intval', $params['templateIds'] )
						: array( 15232, 15229, 14983, 15222, 15226, 15339, 39699 );
					return $this->apply_elementor_db_import( $dataset, $template_ids, $mode );
				},
				$actor,
				$base_version,
				$summary
			);

			return new WP_REST_Response( $result, 200 );
		} catch ( Kiseki_Relation_Conflict_Exception $e ) {
			return new WP_REST_Response(
				array(
					'code'           => 'version_conflict',
					'message'        => $e->getMessage(),
					'currentVersion' => $e->getCode(),
				),
				409
			);
		} catch ( InvalidArgumentException $e ) {
			return new WP_REST_Response( array( 'message' => $e->getMessage() ), 400 );
		} catch ( Throwable $e ) {
			error_log( '[kiseki-archive] post_history_admin_import error: ' . $e->getMessage() );
			return new WP_REST_Response( array( 'message' => '执行编年史导入时发生服务器内部错误，请查看服务端日志。' ), 500 );
		}
	}

	public function post_admin_restore( WP_REST_Request $request ): WP_REST_Response {
		$params = $request->get_json_params();
		if ( ! is_array( $params ) ) {
			$params = array();
		}
		$file  = (string) ( $params['backupFile'] ?? '' );
		$actor = $this->resolve_actor();

		try {
			if ( '' === trim( $file ) ) {
				throw new InvalidArgumentException( '请指定要回滚的备份文件。' );
			}
			// Allow omitting baseVersion ONLY during emergency recovery when live dataset is unreadable (H6)
			$dataset_readable = true;
			try {
				$this->history_store->read_dataset();
			} catch ( Throwable $e ) {
				$dataset_readable = false;
			}
			$base_version = $this->extract_base_version( $params, $dataset_readable );
			$result       = $this->history_store->restore_backup( $file, $actor, $base_version );
			return new WP_REST_Response( $result, 200 );
		} catch ( Kiseki_Relation_Conflict_Exception $e ) {
			return new WP_REST_Response(
				array(
					'code'           => 'version_conflict',
					'message'        => $e->getMessage(),
					'currentVersion' => $e->getCode(),
				),
				409
			);
		} catch ( InvalidArgumentException $e ) {
			return new WP_REST_Response( array( 'message' => $e->getMessage() ), 400 );
		} catch ( Throwable $e ) {
			error_log( '[kiseki-archive] post_history_admin_restore error: ' . $e->getMessage() );
			return new WP_REST_Response( array( 'message' => '回滚编年史历史备份时发生服务器内部错误，请查看服务端日志。' ), 500 );
		}
	}

	private function apply_json_import( array $dataset, string $content, string $mode ): array {
		$incoming = json_decode( $content, true );
		if ( ! is_array( $incoming ) ) {
			throw new InvalidArgumentException( 'JSON 格式解析失败。' );
		}
		$incoming_events = isset( $incoming['events'] ) && is_array( $incoming['events'] ) ? $incoming['events'] : null;
		if ( null === $incoming_events ) {
			throw new InvalidArgumentException( 'JSON 必须包含 events 数组。' );
		}

		$clean_events = array();
		foreach ( $incoming_events as $raw_ev ) {
			if ( ! is_array( $raw_ev ) ) {
				throw new InvalidArgumentException( 'events 数组中包含非对象项。' );
			}
			$clean_events[] = $this->sanitize_event( $raw_ev );
		}

		// Merge incoming games BEFORE events so events referencing newly imported games validate cleanly (M7)
		if ( ! empty( $incoming['games'] ) && is_array( $incoming['games'] ) ) {
			$clean_games = array();
			foreach ( $incoming['games'] as $g ) {
				if ( is_array( $g ) ) {
					$clean_games[] = $this->sanitize_game( $g );
				}
			}
			if ( 'replace' === $mode && ! empty( $clean_games ) ) {
				$dataset['games'] = $clean_games;
			} elseif ( ! empty( $clean_games ) ) {
				$g_map = array();
				foreach ( $dataset['games'] as $idx => $exg ) {
					if ( ! empty( $exg['id'] ) ) {
						$g_map[ (string) $exg['id'] ] = $idx;
					}
				}
				foreach ( $clean_games as $cg ) {
					if ( isset( $g_map[ $cg['id'] ] ) ) {
						$dataset['games'][ $g_map[ $cg['id'] ] ] = $cg;
					} else {
						$g_map[ $cg['id'] ] = count( $dataset['games'] );
						$dataset['games'][] = $cg;
					}
				}
			}
		}

		if ( 'replace' === $mode ) {
			if ( empty( $clean_events ) ) {
				throw new InvalidArgumentException( '全量替换模式不允许导入空的 events 数组。' );
			}
			$dataset['events'] = $clean_events;
			return $dataset;
		}

		$idx_map = array();
		foreach ( $dataset['events'] as $idx => $ex ) {
			if ( ! empty( $ex['id'] ) ) {
				$idx_map[ (string) $ex['id'] ] = $idx;
			}
		}
		foreach ( $clean_events as $ev ) {
			if ( isset( $idx_map[ $ev['id'] ] ) ) {
				$dataset['events'][ $idx_map[ $ev['id'] ] ] = $ev;
			} else {
				$idx_map[ $ev['id'] ] = count( $dataset['events'] );
				$dataset['events'][]  = $ev;
			}
		}
		return $dataset;
	}

	/**
	 * Lossless CSV import (H5, L6): preserves sortDayHint, approx, time, imagesJson,
	 * passes escape='' to fgetcsv, validates regions with row numbers, and merges only present columns.
	 */
	private function apply_csv_import( array $dataset, string $content, string $mode ): array {
		$content = preg_replace( '/^\xEF\xBB\xBF/', '', $content );
		$fp      = fopen( 'php://temp', 'r+' );
		fwrite( $fp, (string) $content );
		rewind( $fp );

		$headers = fgetcsv( $fp, 0, ',', '"', '' );
		if ( ! is_array( $headers ) || empty( $headers ) ) {
			fclose( $fp );
			throw new InvalidArgumentException( 'CSV 文件缺少表头行。' );
		}
		$headers    = array_map( static fn( $h ): string => strtolower( trim( (string) $h ) ), $headers );
		$header_set = array_flip( $headers );

		$existing_by_id = array();
		foreach ( $dataset['events'] as $ex ) {
			if ( ! empty( $ex['id'] ) ) {
				$existing_by_id[ (string) $ex['id'] ] = $ex;
			}
		}

		$parsed = array();
		$row_i  = 1;
		while ( false !== ( $row = fgetcsv( $fp, 0, ',', '"', '' ) ) ) {
			++$row_i;
			if ( count( $row ) === 1 && '' === trim( (string) $row[0] ) ) {
				continue;
			}
			$assoc = array();
			foreach ( $headers as $col_idx => $col_name ) {
				$assoc[ $col_name ] = trim( (string) ( $row[ $col_idx ] ?? '' ) );
			}

			$body_col = isset( $header_set['bodymd'] ) ? 'bodymd' : ( isset( $header_set['body'] ) ? 'body' : ( isset( $header_set['description'] ) ? 'description' : '' ) );
			$body     = '' !== $body_col ? ( $assoc[ $body_col ] ?? '' ) : '';
			$row_id   = '' !== ( $assoc['id'] ?? '' ) ? $assoc['id'] : ( 'ev_csv_' . $row_i . '_' . substr( md5( $body . $row_i ), 0, 6 ) );

			$base_ev = ( 'merge' === $mode && isset( $existing_by_id[ $row_id ] ) ) ? $existing_by_id[ $row_id ] : null;
			if ( '' === $body && null === $base_ev ) {
				continue;
			}

			$date = is_array( $base_ev['date'] ?? null )
				? $base_ev['date']
				: array( 'epoch' => 'septian', 'tieBreaker' => 10 );

			if ( isset( $header_set['epoch'] ) && '' !== $assoc['epoch'] ) {
				$date['epoch'] = $assoc['epoch'];
			}
			if ( isset( $header_set['tiebreaker'] ) && '' !== $assoc['tiebreaker'] && is_numeric( $assoc['tiebreaker'] ) ) {
				$date['tieBreaker'] = (int) $assoc['tiebreaker'];
			}

			$int_date_cols = array(
				'year'        => 'year',
				'month'       => 'month',
				'day'         => 'day',
				'endyear'     => 'endYear',
				'endmonth'    => 'endMonth',
				'endday'      => 'endDay',
				'sortdayhint' => 'sortDayHint',
			);
			foreach ( $int_date_cols as $csv_key => $target ) {
				if ( isset( $header_set[ $csv_key ] ) ) {
					if ( '' !== $assoc[ $csv_key ] && is_numeric( $assoc[ $csv_key ] ) ) {
						$date[ $target ] = (int) $assoc[ $csv_key ];
					} else {
						unset( $date[ $target ] );
					}
				}
			}
			if ( isset( $header_set['season'] ) ) {
				if ( '' !== $assoc['season'] ) {
					$date['season'] = $assoc['season'];
				} else {
					unset( $date['season'] );
				}
			}
			if ( isset( $header_set['time'] ) ) {
				if ( '' !== $assoc['time'] ) {
					$date['time'] = $assoc['time'];
				} else {
					unset( $date['time'] );
				}
			}
			if ( isset( $header_set['approx'] ) ) {
				$av = strtolower( $assoc['approx'] );
				if ( in_array( $av, array( '1', 'true', 'yes', 'y' ), true ) ) {
					$date['approx'] = true;
				} else {
					unset( $date['approx'] );
				}
			}
			if ( isset( $header_set['displayoverride'] ) ) {
				if ( '' !== $assoc['displayoverride'] ) {
					$date['displayOverride'] = $assoc['displayoverride'];
				} else {
					unset( $date['displayOverride'] );
				}
			}
			if ( isset( $header_set['branchlabel'] ) ) {
				if ( '' !== $assoc['branchlabel'] ) {
					$date['branchLabel'] = $assoc['branchlabel'];
				} else {
					unset( $date['branchLabel'] );
				}
			}

			$reg_col = isset( $header_set['regionids'] ) ? 'regionids' : ( isset( $header_set['regions'] ) ? 'regions' : '' );
			if ( '' !== $reg_col ) {
				$raw_regions = array_values( array_filter( array_map( 'trim', preg_split( '/[,;|]/', $assoc[ $reg_col ] ?? '' ) ) ) );
				foreach ( $raw_regions as $rr ) {
					if ( ! in_array( $rr, Kiseki_History_Json_Store::VALID_REGIONS, true ) ) {
						fclose( $fp );
						throw new InvalidArgumentException( "CSV 第 {$row_i} 行包含未知的地域 ID：{$rr}" );
					}
				}
			} else {
				$raw_regions = $base_ev['regionIds'] ?? array( 'continental' );
			}

			$ent_col = isset( $header_set['entityids'] ) ? 'entityids' : ( isset( $header_set['entities'] ) ? 'entities' : '' );
			if ( '' !== $ent_col ) {
				$raw_entities = array_values( array_filter( array_map( 'trim', preg_split( '/[,;|]/', $assoc[ $ent_col ] ?? '' ) ) ) );
			} else {
				$raw_entities = $base_ev['entityIds'] ?? array();
			}

			$images = $base_ev['images'] ?? array();
			if ( isset( $header_set['imagesjson'] ) ) {
				if ( '' === $assoc['imagesjson'] ) {
					$images = array();
				} else {
					$dec_imgs = json_decode( $assoc['imagesjson'], true );
					if ( ! is_array( $dec_imgs ) ) {
						fclose( $fp );
						throw new InvalidArgumentException( "CSV 第 {$row_i} 行 imagesJson 不是合法 JSON 数组。" );
					}
					$images = $dec_imgs;
				}
			}

			$raw_ev = array(
				'id'         => $row_id,
				'date'       => $date,
				'eraId'      => isset( $header_set['eraid'] ) ? $assoc['eraid'] : ( $base_ev['eraId'] ?? '' ),
				'title'      => isset( $header_set['title'] ) ? $assoc['title'] : ( $base_ev['title'] ?? '' ),
				'bodyMd'     => '' !== $body_col ? $body : ( $base_ev['bodyMd'] ?? '' ),
				'category'   => isset( $header_set['category'] ) ? $assoc['category'] : ( $base_ev['category'] ?? 'story' ),
				'importance' => isset( $header_set['importance'] ) ? $assoc['importance'] : ( $base_ev['importance'] ?? 'detail' ),
				'regionIds'  => $raw_regions,
				'gameId'     => isset( $header_set['gameid'] ) ? $assoc['gameid'] : ( $base_ev['gameId'] ?? '' ),
				'entityIds'  => $raw_entities,
				'images'     => $images,
				'status'     => isset( $header_set['status'] ) ? $assoc['status'] : ( $base_ev['status'] ?? 'published' ),
			);

			try {
				$parsed[] = $this->sanitize_event( $raw_ev );
			} catch ( InvalidArgumentException $e ) {
				fclose( $fp );
				throw new InvalidArgumentException( "CSV 第 {$row_i} 行数据无效：" . $e->getMessage() );
			}
		}
		fclose( $fp );

		if ( empty( $parsed ) ) {
			throw new InvalidArgumentException( 'CSV 中未解析到任何有效事件。' );
		}
		if ( 'replace' === $mode ) {
			$dataset['events'] = $parsed;
			return $dataset;
		}
		$idx_map = array();
		foreach ( $dataset['events'] as $idx => $ex ) {
			if ( ! empty( $ex['id'] ) ) {
				$idx_map[ (string) $ex['id'] ] = $idx;
			}
		}
		foreach ( $parsed as $ev ) {
			if ( isset( $idx_map[ $ev['id'] ] ) ) {
				$dataset['events'][ $idx_map[ $ev['id'] ] ] = $ev;
			} else {
				$idx_map[ $ev['id'] ] = count( $dataset['events'] );
				$dataset['events'][]  = $ev;
			}
		}
		return $dataset;
	}

	private function apply_elementor_db_import( array $dataset, array $template_ids, string $mode ): array {
		$imported           = array();
		$tpl_default_region = array(
			15232 => 'continental',
			15229 => 'continental',
			14983 => 'liberl',
			15222 => 'crossbell',
			15226 => 'erebonia',
			15339 => 'crossbell',
			39699 => 'calvard',
		);

		foreach ( $template_ids as $tid ) {
			$raw_ed = (string) get_post_meta( (int) $tid, '_elementor_data', true );
			if ( '' === $raw_ed ) {
				continue;
			}
			$decoded = json_decode( $raw_ed, true );
			if ( ! is_array( $decoded ) ) {
				continue;
			}
			$cards = array();
			$walk  = static function ( array $nodes ) use ( &$walk, &$cards ): void {
				foreach ( $nodes as $n ) {
					if ( ! is_array( $n ) ) {
						continue;
					}
					if ( ( $n['widgetType'] ?? '' ) === 'jet-timeline' && ! empty( $n['settings']['cards_list'] ) && is_array( $n['settings']['cards_list'] ) ) {
						foreach ( $n['settings']['cards_list'] as $c ) {
							if ( is_array( $c ) ) {
								$cards[] = $c;
							}
						}
					}
					if ( ! empty( $n['elements'] ) && is_array( $n['elements'] ) ) {
						$walk( $n['elements'] );
					}
				}
			};
			$walk( $decoded );

			$last_date = array(
				'epoch'      => ( 15232 === (int) $tid ) ? 'pre_collapse' : 'septian',
				'year'       => 1200,
				'tieBreaker' => 10,
			);
			foreach ( $cards as $idx => $c ) {
				$title = trim( (string) ( $c['item_title'] ?? '' ) );
				$desc  = trim( (string) ( $c['item_desc'] ?? '' ) );
				$meta  = trim( (string) ( $c['item_meta'] ?? '' ) );
				if ( '' !== $title && '' === $desc ) {
					if ( str_contains( $title, '暗黑时代' ) ) {
						$last_date = array( 'epoch' => 'dark_age', 'tieBreaker' => 0 );
					}
					continue;
				}
				if ( '' === $desc ) {
					continue;
				}
				$date = $last_date;
				if ( '' !== $meta && preg_match( '/^约?(\d{1,4})(?:年|-)(\d{1,2})(?:月|-)(\d{1,2})/u', $meta, $m ) ) {
					$date = array(
						'epoch'      => 'septian',
						'year'       => (int) $m[1],
						'month'      => (int) $m[2],
						'day'        => (int) $m[3],
						'tieBreaker' => 10,
					);
				} elseif ( '' !== $meta && preg_match( '/^约?(\d{1,4})(?:年|-)(\d{1,2})月?$/u', $meta, $m ) ) {
					$date = array(
						'epoch'      => 'septian',
						'year'       => (int) $m[1],
						'month'      => (int) $m[2],
						'tieBreaker' => 10,
					);
				} elseif ( '' !== $meta && preg_match( '/^约?(\d{1,4})年?$/u', $meta, $m ) ) {
					$date = array(
						'epoch'      => 'septian',
						'year'       => (int) $m[1],
						'tieBreaker' => 10,
					);
				} else {
					$date['tieBreaker'] = min( 999, (int) ( $date['tieBreaker'] ?? 0 ) + 10 );
				}
				$last_date  = $date;
				$imported[] = $this->sanitize_event(
					array(
						'id'         => sprintf( 'ev_%d_%03d', (int) $tid, $idx ),
						'date'       => $date,
						'bodyMd'     => $desc,
						'category'   => 'story',
						'importance' => 'detail',
						'regionIds'  => array( $tpl_default_region[ (int) $tid ] ?? 'continental' ),
						'entityIds'  => array(),
						'status'     => 'published',
					)
				);
			}
		}

		if ( empty( $imported ) ) {
			throw new InvalidArgumentException( '当前站点未找到旧版 Elementor 编年史模板数据。' );
		}
		if ( 'replace' === $mode ) {
			$dataset['events'] = $imported;
			return $dataset;
		}
		$idx_map = array();
		foreach ( $dataset['events'] as $idx => $ex ) {
			if ( ! empty( $ex['id'] ) ) {
				$idx_map[ (string) $ex['id'] ] = $idx;
			}
		}
		$added = 0;
		foreach ( $imported as $ev ) {
			if ( ! isset( $idx_map[ $ev['id'] ] ) ) {
				$idx_map[ $ev['id'] ] = count( $dataset['events'] );
				$dataset['events'][]  = $ev;
				++$added;
			}
		}
		if ( 0 === $added ) {
			throw new InvalidArgumentException( '未发现新增的旧版模板事件，无需重复导入。' );
		}
		return $dataset;
	}

	private function sanitize_slug_id( $raw, string $field_name ): string {
		$id = preg_replace( '/[^a-zA-Z0-9_\-]/', '', trim( (string) $raw ) );
		if ( '' === $id || strlen( $id ) > 80 ) {
			throw new InvalidArgumentException( "字段 {$field_name} 必须是 1~80 位字母/数字/下划线/连字符。" );
		}
		return $id;
	}

	private function sanitize_event( array $raw ): array {
		$id = $this->sanitize_slug_id( $raw['id'] ?? '', 'id' );

		$raw_date = isset( $raw['date'] ) && is_array( $raw['date'] ) ? $raw['date'] : array();
		$epoch    = (string) ( $raw_date['epoch'] ?? 'septian' );
		if ( ! in_array( $epoch, Kiseki_History_Json_Store::VALID_EPOCHS, true ) ) {
			throw new InvalidArgumentException( '非法的纪元类型：' . $epoch );
		}

		$date = array(
			'epoch'      => $epoch,
			'tieBreaker' => isset( $raw_date['tieBreaker'] ) && is_numeric( $raw_date['tieBreaker'] )
				? max( 0, min( 999, (int) $raw_date['tieBreaker'] ) )
				: 10,
		);
		if ( 'septian' === $epoch ) {
			if ( ! isset( $raw_date['year'] ) || ! is_numeric( $raw_date['year'] ) ) {
				throw new InvalidArgumentException( '七耀历事件必须填写年份。' );
			}
			$date['year'] = max( 0, min( 9999, (int) $raw_date['year'] ) );
			if ( isset( $raw_date['month'] ) && '' !== $raw_date['month'] && null !== $raw_date['month'] && is_numeric( $raw_date['month'] ) ) {
				$m = (int) $raw_date['month'];
				if ( $m >= 1 && $m <= 12 ) {
					$date['month'] = $m;
				}
			} elseif ( ! empty( $raw_date['season'] ) && in_array( (string) $raw_date['season'], Kiseki_History_Json_Store::VALID_SEASONS, true ) ) {
				$date['season'] = (string) $raw_date['season'];
			}
			if ( isset( $raw_date['day'] ) && '' !== $raw_date['day'] && null !== $raw_date['day'] && is_numeric( $raw_date['day'] ) ) {
				$d = (int) $raw_date['day'];
				if ( $d >= 1 && $d <= 31 ) {
					$date['day'] = $d;
				}
			}
			if ( isset( $raw_date['endYear'] ) && '' !== $raw_date['endYear'] && null !== $raw_date['endYear'] && is_numeric( $raw_date['endYear'] ) ) {
				$date['endYear'] = max( 0, min( 9999, (int) $raw_date['endYear'] ) );
			}
			if ( isset( $raw_date['endMonth'] ) && '' !== $raw_date['endMonth'] && null !== $raw_date['endMonth'] && is_numeric( $raw_date['endMonth'] ) ) {
				$em = (int) $raw_date['endMonth'];
				if ( $em >= 1 && $em <= 12 ) {
					$date['endMonth'] = $em;
				}
			}
			if ( isset( $raw_date['endDay'] ) && '' !== $raw_date['endDay'] && null !== $raw_date['endDay'] && is_numeric( $raw_date['endDay'] ) ) {
				$ed = (int) $raw_date['endDay'];
				if ( $ed >= 1 && $ed <= 31 ) {
					$date['endDay'] = $ed;
				}
			}
			if ( isset( $raw_date['sortDayHint'] ) && '' !== $raw_date['sortDayHint'] && null !== $raw_date['sortDayHint'] && is_numeric( $raw_date['sortDayHint'] ) ) {
				$date['sortDayHint'] = max( 0, min( 31, (int) $raw_date['sortDayHint'] ) );
			}
		}

		if ( ! empty( $raw_date['approx'] ) ) {
			$date['approx'] = true;
		}
		if ( ! empty( $raw_date['time'] ) && is_string( $raw_date['time'] ) ) {
			$t = sanitize_text_field( $raw_date['time'] );
			if ( '' !== $t ) {
				$date['time'] = mb_substr( $t, 0, 20 );
			}
		}
		if ( ! empty( $raw_date['branchLabel'] ) && is_string( $raw_date['branchLabel'] ) ) {
			$bl = sanitize_text_field( $raw_date['branchLabel'] );
			if ( '' !== $bl ) {
				$date['branchLabel'] = mb_substr( $bl, 0, 80 );
			}
		}
		if ( ! empty( $raw_date['displayOverride'] ) && is_string( $raw_date['displayOverride'] ) ) {
			$do = sanitize_text_field( $raw_date['displayOverride'] );
			if ( '' !== $do ) {
				$date['displayOverride'] = mb_substr( $do, 0, 80 );
			}
		}

		$era_id = (string) ( $raw['eraId'] ?? '' );
		if ( ! in_array( $era_id, Kiseki_History_Json_Store::VALID_ERAS, true ) ) {
			if ( 'pre_collapse' === $epoch ) {
				$era_id = 'ancient';
			} elseif ( 'dark_age' === $epoch ) {
				$era_id = 'early_septian';
			} else {
				$y      = (int) ( $date['year'] ?? 0 );
				$era_id = $y < 1150 ? 'early_septian' : ( $y <= 1200 ? 'post_orbal' : 'modern_arcs' );
			}
		}

		$category = (string) ( $raw['category'] ?? 'story' );
		if ( ! in_array( $category, Kiseki_History_Json_Store::VALID_CATEGORIES, true ) ) {
			$category = 'story';
		}
		$importance = (string) ( $raw['importance'] ?? 'detail' );
		if ( ! in_array( $importance, Kiseki_History_Json_Store::VALID_IMPORTANCE, true ) ) {
			$importance = 'detail';
		}

		$region_ids = array();
		if ( isset( $raw['regionIds'] ) && is_array( $raw['regionIds'] ) ) {
			foreach ( $raw['regionIds'] as $r ) {
				$rs = (string) $r;
				if ( in_array( $rs, Kiseki_History_Json_Store::VALID_REGIONS, true ) && ! in_array( $rs, $region_ids, true ) ) {
					$region_ids[] = $rs;
				}
			}
		}
		if ( empty( $region_ids ) ) {
			$region_ids = array( 'continental' );
		}

		// Preserve literal '<' (e.g. HP<3); both React and SSR escape strictly (L7)
		$raw_body = (string) ( $raw['bodyMd'] ?? '' );
		$body_md  = trim( (string) preg_replace( '/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/u', '', $raw_body ) );
		if ( '' === $body_md ) {
			throw new InvalidArgumentException( '事件正文不能为空。' );
		}
		$body_md = mb_substr( $body_md, 0, 8000 );

		$entity_ids = array();
		if ( isset( $raw['entityIds'] ) && is_array( $raw['entityIds'] ) ) {
			foreach ( $raw['entityIds'] as $eid ) {
				$clean_eid = preg_replace( '/[^a-zA-Z0-9_\-]/', '', trim( (string) $eid ) );
				if ( '' !== $clean_eid && ! in_array( $clean_eid, $entity_ids, true ) ) {
					$entity_ids[] = $clean_eid;
				}
			}
		}

		$out = array(
			'id'         => $id,
			'date'       => $date,
			'sortKey'    => Kiseki_History_Json_Store::compute_sort_key( $date ),
			'eraId'      => $era_id,
			'bodyMd'     => $body_md,
			'category'   => $category,
			'importance' => $importance,
			'regionIds'  => $region_ids,
			'entityIds'  => $entity_ids,
			'status'     => ( ( $raw['status'] ?? 'published' ) === 'draft' ) ? 'draft' : 'published',
		);

		$title = sanitize_text_field( (string) ( $raw['title'] ?? '' ) );
		if ( '' !== $title ) {
			$out['title'] = mb_substr( $title, 0, 140 );
		}

		if ( ! empty( $raw['gameId'] ) && is_string( $raw['gameId'] ) ) {
			$gid = preg_replace( '/[^a-zA-Z0-9_\-]/', '', trim( $raw['gameId'] ) );
			if ( '' !== $gid ) {
				$out['gameId'] = $gid;
			}
		}

		if ( ! empty( $raw['images'] ) && is_array( $raw['images'] ) ) {
			$clean_imgs = array();
			foreach ( array_slice( $raw['images'], 0, 8 ) as $img ) {
				if ( ! is_array( $img ) || empty( $img['url'] ) ) {
					continue;
				}
				$url = esc_url_raw( (string) $img['url'], array( 'http', 'https' ) );
				if ( '' === $url ) {
					continue;
				}
				$item = array( 'url' => $url );
				if ( ! empty( $img['caption'] ) ) {
					$item['caption'] = mb_substr( sanitize_text_field( (string) $img['caption'] ), 0, 160 );
				}
				$clean_imgs[] = $item;
			}
			if ( ! empty( $clean_imgs ) ) {
				$out['images'] = $clean_imgs;
			}
		}

		return $out;
	}

	private function sanitize_game( array $raw ): array {
		$id    = $this->sanitize_slug_id( $raw['id'] ?? '', 'game.id' );
		$title = sanitize_text_field( (string) ( $raw['title'] ?? '' ) );
		if ( '' === $title ) {
			throw new InvalidArgumentException( '作品名称不能为空。' );
		}
		$era_id = (string) ( $raw['eraId'] ?? 'modern_arcs' );
		if ( ! in_array( $era_id, Kiseki_History_Json_Store::VALID_ERAS, true ) ) {
			$era_id = 'modern_arcs';
		}
		$region_id = (string) ( $raw['regionId'] ?? 'continental' );
		if ( ! in_array( $region_id, Kiseki_History_Json_Store::VALID_REGIONS, true ) ) {
			$region_id = 'continental';
		}
		$accent = trim( (string) ( $raw['accent'] ?? '#38bdf8' ) );
		if ( ! preg_match( '/^#[0-9a-fA-F]{3,8}$/', $accent ) ) {
			$accent = '#38bdf8';
		}

		$out = array(
			'id'            => $id,
			'title'         => mb_substr( $title, 0, 100 ),
			'yearLabel'     => mb_substr( sanitize_text_field( (string) ( $raw['yearLabel'] ?? '' ) ), 0, 40 ),
			'eraId'         => $era_id,
			'regionId'      => $region_id,
			'accent'        => $accent,
			'anchorSortKey' => isset( $raw['anchorSortKey'] ) && is_numeric( $raw['anchorSortKey'] ) ? (int) $raw['anchorSortKey'] : 0,
			'order'         => isset( $raw['order'] ) && is_numeric( $raw['order'] ) ? (int) $raw['order'] : 100,
		);
		$sub = sanitize_text_field( (string) ( $raw['subtitle'] ?? '' ) );
		if ( '' !== $sub ) {
			$out['subtitle'] = mb_substr( $sub, 0, 120 );
		}
		if ( ! empty( $raw['logoUrl'] ) ) {
			$logo = esc_url_raw( (string) $raw['logoUrl'], array( 'http', 'https' ) );
			if ( '' !== $logo ) {
				$out['logoUrl'] = $logo;
			}
		}
		return $out;
	}
}
