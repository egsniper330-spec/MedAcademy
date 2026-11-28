<?php

declare(strict_types=1);

namespace MedAcademy\Controllers;

use MedAcademy\Database\Database;
use MedAcademy\Http\Request;
use MedAcademy\Services\PdfForensicClient;

/**
 * GET /admin/system/watermark-service (Super Admin only, read-only).
 *
 * Every field comes from a real probe made during the request:
 *   1. the VPS answers over TLS (pinned CA) and when its certificate expires,
 *   2. the watermark service is ready to issue (its /readyz, which tests the engine),
 *   3. its worker pool and queue (signed /internal/queue/stats) and the PHP-side
 *      job queue (lesson_material_pdf_jobs) that the watermark-worker cron drains.
 * Secrets, keys and the VPS address are never returned (only host:port presence).
 */
final class WatermarkServiceController
{
    private const STUCK_MINUTES = 15;

    public function status(Request $request): array
    {
        $checks = [];
        $enabled = PdfForensicClient::enabled();
        if (!$enabled) {
            return ['generated_at' => gmdate('c'), 'overall' => 'down', 'checks' => [[
                'id' => 'configured', 'name' => 'Service configured', 'status' => 'down',
                'message' => 'The watermark service is switched off or its address/keys are missing on the server.',
            ]]];
        }
        $client = new PdfForensicClient();

        // 1. VPS reachable + healthy
        $h = $client->probe('/healthz', false);
        $up = $h['ok'] && ($h['json']['status'] ?? '') === 'ok';
        $checks[] = [
            'id' => 'vps', 'name' => 'VPS reachable', 'status' => $up ? ($h['seconds'] > 2.0 ? 'warning' : 'ok') : 'down',
            'latency_ms' => (int) round($h['seconds'] * 1000),
            'message' => $up ? 'The VPS answered the health check over a verified TLS connection.'
                : 'The VPS did not answer the health check (' . ($h['error'] ?? 'no response') . ').',
        ];

        // 1b. Certificate expiry (informational: read-only handshake)
        $cert = $this->certExpiry($client->baseUrl());
        if ($cert !== null) {
            $days = (int) floor(($cert - time()) / 86400);
            $checks[] = [
                'id' => 'certificate', 'name' => 'TLS certificate', 'status' => $days < 0 ? 'down' : ($days < 14 ? 'warning' : 'ok'),
                'days_left' => $days,
                'message' => $days < 0 ? 'The certificate has expired.' : "The certificate is valid for $days more days.",
            ];
        }

        // 2. Service ready to issue watermarks
        $r = $client->probe('/readyz', false);
        $ready = $r['ok'] && ($r['json']['status'] ?? '') === 'ready';
        $checks[] = [
            'id' => 'service', 'name' => 'Watermark service ready', 'status' => $ready ? 'ok' : ($up ? 'down' : 'unknown'),
            'latency_ms' => (int) round($r['seconds'] * 1000),
            'message' => $ready ? 'The service reports it can issue watermarks.'
                : ($up ? 'The VPS is up but the watermark engine reports it is not ready (' . ($r['error'] ?? 'degraded') . ').'
                    : 'Not tested because the VPS is unreachable.'),
        ];

        // 3a. Worker pool on the VPS
        $q = $up ? $client->probe('/internal/queue/stats', true) : null;
        if ($q !== null && $q['ok'] && is_array($q['json'])) {
            $jobs = is_array($q['json']['jobs'] ?? null) ? $q['json']['jobs'] : [];
            $workers = (int) ($q['json']['workers'] ?? 0);
            $failed = (int) ($jobs['failed'] ?? 0);
            $checks[] = [
                'id' => 'workers', 'name' => 'Service workers', 'status' => $workers > 0 ? 'ok' : 'down',
                'workers' => $workers, 'queued' => (int) ($jobs['queued'] ?? 0), 'processing' => (int) ($jobs['processing'] ?? 0),
                'succeeded' => (int) ($jobs['succeeded'] ?? 0), 'failed' => $failed,
                'message' => $workers > 0 ? "$workers worker(s) configured; the signed status call was accepted."
                    : 'The service reports zero workers.',
            ];
        } else {
            $checks[] = [
                'id' => 'workers', 'name' => 'Service workers', 'status' => $up ? 'down' : 'unknown',
                'message' => $up ? 'The signed status call was refused (' . ($q['error'] ?? 'no response') . '): keys may not match.'
                    : 'Not tested because the VPS is unreachable.',
            ];
        }

        // 3b. PHP-side queue drained by the watermark-worker script
        $db = Database::instance();
        $rows = $db->select('SELECT status, COUNT(*) AS n FROM lesson_material_pdf_jobs GROUP BY status') ?? [];
        $by = [];
        foreach ($rows as $row) {
            $by[(string) $row['status']] = (int) $row['n'];
        }
        $stuck = (int) $db->value(
            "SELECT COUNT(*) FROM lesson_material_pdf_jobs WHERE status IN ('queued','processing') AND updated_at < DATE_SUB(UTC_TIMESTAMP(6), INTERVAL " . self::STUCK_MINUTES . ' MINUTE)',
            [],
            0
        );
        $failed24 = (int) $db->value(
            "SELECT COUNT(*) FROM lesson_material_pdf_jobs WHERE status = 'failed' AND updated_at >= DATE_SUB(UTC_TIMESTAMP(6), INTERVAL 24 HOUR)",
            [],
            0
        );
        $lastReady = $db->value('SELECT MAX(ready_at) FROM lesson_material_pdf_jobs', [], null);
        $lastErr = $db->value("SELECT last_error FROM lesson_material_pdf_jobs WHERE last_error IS NOT NULL ORDER BY updated_at DESC LIMIT 1", [], null);
        $status = $stuck > 0 ? 'warning' : 'ok';
        if ($failed24 > 0 && $stuck === 0) {
            $status = 'warning';
        }
        $checks[] = [
            'id' => 'script', 'name' => 'Watermark worker script', 'status' => $status,
            'queued' => $by['queued'] ?? 0, 'processing' => $by['processing'] ?? 0, 'ready' => $by['ready'] ?? 0,
            'failed' => $by['failed'] ?? 0, 'stuck' => $stuck, 'failed_24h' => $failed24,
            'last_ready_at' => $lastReady, 'last_error' => $lastErr,
            'message' => $stuck > 0
                ? "$stuck job(s) have been waiting longer than " . self::STUCK_MINUTES . ' minutes: the worker script may not be running.'
                : ($failed24 > 0 ? "$failed24 job(s) failed in the last 24 hours." : (array_sum($by) === 0 ? 'No stuck jobs, but no watermark job has ever been recorded, so the worker script is not proven to run yet.' : 'No stuck jobs. The queue is draining normally.')),
        ];

        $order = ['down' => 3, 'warning' => 2, 'unknown' => 1, 'ok' => 0];
        $overall = 'ok';
        foreach ($checks as $c) {
            if ($order[$c['status']] > $order[$overall]) {
                $overall = $c['status'];
            }
        }
        return ['generated_at' => gmdate('c'), 'overall' => $overall, 'checks' => $checks];
    }

    private function certExpiry(string $baseUrl): ?int
    {
        $parts = parse_url($baseUrl);
        if (!is_array($parts) || ($parts['scheme'] ?? '') !== 'https' || empty($parts['host'])) {
            return null;
        }
        $ctx = stream_context_create(['ssl' => ['capture_peer_cert' => true, 'verify_peer' => false, 'verify_peer_name' => false]]);
        $fp = @stream_socket_client('ssl://' . $parts['host'] . ':' . ($parts['port'] ?? 443), $en, $es, 6, STREAM_CLIENT_CONNECT, $ctx);
        if (!$fp) {
            return null;
        }
        $params = stream_context_get_params($fp);
        fclose($fp);
        $cert = $params['options']['ssl']['peer_certificate'] ?? null;
        $info = $cert ? openssl_x509_parse($cert) : null;
        return is_array($info) && isset($info['validTo_time_t']) ? (int) $info['validTo_time_t'] : null;
    }
}
