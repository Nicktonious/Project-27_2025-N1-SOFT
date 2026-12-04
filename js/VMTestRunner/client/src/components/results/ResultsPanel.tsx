import type { RunStatus } from '@shared/api.contract.ts';
import type { ChannelChangeEvent, ScenarioReport, TimelineEvent } from '@shared/scenario.schema.ts';
import { Accordion } from '../ui/Accordion.tsx';
import { Badge } from '../ui/Badge.tsx';
import { JsonViewer } from '../ui/JsonViewer.tsx';
import { ChannelTimingDiagram } from './ChannelTimingDiagram.tsx';
import styles from './ResultsPanel.module.css';

export interface ExpectedCellItem {
    row?: number;
    column?: number;
    expectedResult?: 'OK' | 'FAIL';
}

interface ResultsPanelProps {
    runId: string | null;
    status: RunStatus;
    timeline: TimelineEvent[];
    channelEvents: ChannelChangeEvent[];
    report: ScenarioReport | null;
    error: string | null;
    expectedCells?: ExpectedCellItem[];
}

const STATUS_META: Record<RunStatus, { label: string; tone: 'neutral' | 'info' | 'success' | 'warning' | 'danger' }> = {
    IDLE: { label: 'Готов к запуску', tone: 'neutral' },
    RUNNING: { label: 'Выполняется...', tone: 'info' },
    COMPLETED: { label: 'Завершён', tone: 'success' },
    ABORTED: { label: 'Прерван', tone: 'warning' },
    TIMED_OUT: { label: 'Таймаут', tone: 'danger' },
    ERROR: { label: 'Ошибка', tone: 'danger' },
};

function getTimelineMsgClass(ev: TimelineEvent): string | undefined {
    if (ev.level === 'E') return styles.msgError;
    if (ev.level === 'W' || ev.kind === 'fault') return styles.msgWarn;
    if (ev.kind === 'response') return styles.msgOk;
    return undefined;
}

export function ResultsPanel({
    runId,
    status,
    timeline,
    channelEvents,
    report,
    error,
    expectedCells = [],
}: ResultsPanelProps) {
    const meta = STATUS_META[status];

    const comparisonRows = (() => {
        if (!report) return [];
        if (expectedCells.length === 0) {
            return report.responses.map((item, idx) => ({
                key: `${item.Response.ID}-${idx}`,
                label: item.Response.Cell
                    ? `[${item.Response.Cell.row}:${item.Response.Cell.column}]`
                    : item.Response.Target,
                expected: undefined as 'OK' | 'FAIL' | undefined,
                actual: item.Response.Result,
            }));
        }
        return expectedCells.map((cell, idx) => {
            const matched = report.responses.find(
                (r) => r.Response.Cell?.row === cell.row && r.Response.Cell?.column === cell.column
            );
            return {
                key: `${cell.row}-${cell.column}-${idx}`,
                label: `[${cell.row}:${cell.column}]`,
                expected: cell.expectedResult ?? 'OK',
                actual: matched?.Response.Result,
            };
        });
    })();

    return (
        <div className={styles.card}>
            <div className={styles.header}>
                <span className={styles.title}>Результаты запуска {runId ? `#${runId}` : ''}</span>
                <Badge tone={meta.tone}>{meta.label}</Badge>
            </div>

            {error && <div className={styles.errorBox}>{error}</div>}

            {status === 'IDLE' && !report && (
                <p className={styles.hint}>
                    Настройте параметры сценария и нажмите «Запустить тест» в верхней панели.
                </p>
            )}

            {report && (
                <>
                    <div className={styles.metrics}>
                        <div className={styles.metric}>
                            <span className={styles.metricLabel}>Длительность</span>
                            <span className={styles.metricValue}>{report.durationMs} мс</span>
                        </div>
                        <div className={styles.metric}>
                            <span className={styles.metricLabel}>Операции каналов (set / get)</span>
                            <span className={styles.metricValue}>
                                {report.channelHistoryCount.set} / {report.channelHistoryCount.get}
                            </span>
                        </div>
                    </div>

                    <div>
                        <h4 className={styles.sectionTitle}>РЕЗУЛЬТАТ ({report.responses.length})</h4>
                        {comparisonRows.length > 0 && (
                            <table className={styles.compareTable}>
                                <thead>
                                    <tr>
                                        <th>Ячейка</th>
                                        <th>Ожидаемый</th>
                                        <th>Фактический</th>
                                        <th>Итог</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {comparisonRows.map((row) => {
                                        const isMatch = row.expected && row.actual ? row.expected === row.actual : null;
                                        return (
                                            <tr key={row.key}>
                                                <td className={styles.mono}>{row.label}</td>
                                                <td>
                                                    {row.expected ? (
                                                        <Badge tone={row.expected === 'OK' ? 'success' : 'danger'}>
                                                            {row.expected}
                                                        </Badge>
                                                    ) : (
                                                        '—'
                                                    )}
                                                </td>
                                                <td>
                                                    {row.actual ? (
                                                        <Badge tone={row.actual === 'OK' ? 'success' : 'danger'}>
                                                            {row.actual}
                                                        </Badge>
                                                    ) : (
                                                        <Badge tone="neutral">Нет ответа</Badge>
                                                    )}
                                                </td>
                                                <td>
                                                    {isMatch === null ? (
                                                        '—'
                                                    ) : (
                                                        <Badge tone={isMatch ? 'success' : 'danger'}>
                                                            {isMatch ? 'Совпало' : 'Расхождение'}
                                                        </Badge>
                                                    )}
                                                </td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        )}
                    </div>

                    {report.responses.length > 0 && (
                        <Accordion title="Полный JSON-ответ Response" defaultOpen={false}>
                            <JsonViewer value={report.responses} collapsed={2} />
                        </Accordion>
                    )}

                    {report.triggeredFaults.length > 0 && (
                        <div>
                            <h4 className={styles.sectionTitle}>Сработавшие аварии ({report.triggeredFaults.length})</h4>
                            <div className={styles.list}>
                                {report.triggeredFaults.map((f, idx) => (
                                    <div key={`${f.id}-${idx}`} className={styles.rowItem}>
                                        <span className={styles.mono}>
                                            {f.id} ({f.actionType})
                                        </span>
                                        <span className={styles.time}>+{f.triggeredAtMs} мс</span>
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}
                </>
            )}

            {channelEvents.length > 0 && (
                <Accordion title={`Диаграмма сигналов каналов (${channelEvents.length})`} defaultOpen>
                    <ChannelTimingDiagram events={channelEvents} />
                </Accordion>
            )}

            {timeline.length > 0 && (
                <div>
                    <h4 className={styles.sectionTitle}>Лента событий ({timeline.length})</h4>
                    <div className={styles.timeline}>
                        {timeline.map((ev, idx) => (
                            <div key={idx} className={styles.timelineRow}>
                                <span className={styles.time}>+{ev.elapsedMs}ms</span>
                                <span className={getTimelineMsgClass(ev)}>{ev.message}</span>
                            </div>
                        ))}
                    </div>
                </div>
            )}

            {report && (
                <Accordion title="Финальное состояние (StatesController.States)" defaultOpen={false}>
                    <JsonViewer value={(report.states ?? {}) as Record<string, unknown>} collapsed={1} />
                </Accordion>
            )}
        </div>
    );
}
