import { randomUUID } from 'node:crypto';
import { EventEmitter2 } from 'eventemitter2';
import type { RunStatus, RunStatusResponse } from '../../shared/api.contract.js';
import type {
    ChannelChangeEvent,
    ScenarioReport,
    TestScenarioInput,
    TimelineEvent,
} from '../../shared/scenario.schema.js';
import { prepareScenario, ScenarioRunner } from './ScenarioRunner.js';

export interface RunRecord {
    runId: string;
    status: RunStatus;
    runner: ScenarioRunner;
    emitter: EventEmitter2;
    timeline: TimelineEvent[];
    channelHistory: ChannelChangeEvent[];
    report: ScenarioReport | null;
    error?: string;
}

const MAX_RUN_HISTORY = 50;

/**
 * Управляет запуском и состоянием тестовых прогонов ScenarioRunner.
 */
export class RunManager {
    private readonly runs = new Map<string, RunRecord>();

    startRun(scenario: TestScenarioInput): RunRecord {
        const prepared = prepareScenario(scenario);

        const runId = randomUUID().slice(0, 8);
        const runner = new ScenarioRunner();
        const emitter = new EventEmitter2();
        const record: RunRecord = {
            runId,
            status: 'RUNNING',
            runner,
            emitter,
            timeline: [],
            channelHistory: [],
            report: null,
        };
        this.runs.set(runId, record);
        this.pruneHistory();

        runner.on('timeline', (ev: TimelineEvent) => {
            record.timeline.push(ev);
            emitter.emit('timeline', ev);
        });
        runner.on('channel', (ev: ChannelChangeEvent) => {
            record.channelHistory.push(ev);
            emitter.emit('channel', ev);
        });

        runner
            .runPrepared(prepared)
            .then((report) => {
                record.report = report;
                record.status = report.aborted ? 'ABORTED' : report.timedOut ? 'TIMED_OUT' : 'COMPLETED';
                emitter.emit('done', this.toStatusResponse(record));
            })
            .catch((err: unknown) => {
                record.status = 'ERROR';
                record.error = err instanceof Error ? err.message : String(err);
                emitter.emit('done', this.toStatusResponse(record));
            });

        return record;
    }

    abortRun(runId: string): boolean {
        const rec = this.runs.get(runId);
        if (!rec || rec.status !== 'RUNNING') return false;
        return rec.runner.abort();
    }

    getRecord(runId: string): RunRecord | undefined {
        return this.runs.get(runId);
    }

    getStatus(runId: string): RunStatusResponse | undefined {
        const rec = this.runs.get(runId);
        return rec ? this.toStatusResponse(rec) : undefined;
    }

    private pruneHistory(): void {
        if (this.runs.size <= MAX_RUN_HISTORY) return;
        for (const [id, rec] of this.runs) {
            if (rec.status !== 'RUNNING') {
                this.runs.delete(id);
                if (this.runs.size <= MAX_RUN_HISTORY) break;
            }
        }
    }

    private toStatusResponse(rec: RunRecord): RunStatusResponse {
        const { runner: _runner, emitter: _emitter, timeline: _timeline, channelHistory: _ch, ...status } = rec;
        return status;
    }
}
