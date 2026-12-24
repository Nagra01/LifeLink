import { isPages } from '../deployment';
import React, { useEffect, useMemo, useState } from 'react';
import {
  Play,
  Pause,
  SkipBack,
  SkipForward,
  RotateCcw,
  FastForward,
  BookOpen,
  Map as MapIcon,
  Layers,
} from 'lucide-react';
import { api } from '../services/api';
import type { BloodBank, Hospital, MapLayerMode, RoutingMode } from '../types';
import { JammuMap } from '../components/JammuMap';

const PSEUDOCODE = [
  '1  dist[source] = 0; others = ∞',
  '2  PQ.push((0, source))',
  '3  while PQ is not empty:',
  '4      (d, u) = PQ.extract_min()',
  '5      if u in settled: continue   // skip stale',
  '6      settled.add(u)',
  '7      if u == target: break       // early stop',
  '8      for each edge (u → v, w) in Adj[u]:',
  '9          if d + w < dist[v]:',
  '10             dist[v] = d + w',
  '11             pred[v] = u; PQ.push((d + w, v))',
  '12 return reconstruct_path(pred, source, target)',
];

const LINE_MAP: Record<number, number> = {
  2: 1,
  5: 5,
  6: 4,
  8: 7,
  9: 8,
  12: 11,
};

interface AlgorithmLabPageProps {
  bloodBank: BloodBank | null;
  hospitals: Hospital[];
  mapLayer: MapLayerMode;
  onChangeMapLayer: (m: MapLayerMode) => void;
}

export const AlgorithmLabPage: React.FC<AlgorithmLabPageProps> = ({
  bloodBank,
  hospitals,
  mapLayer,
  onChangeMapLayer,
}) => {
  const [labMode, setLabMode] = useState<'educational' | 'jammu'>('educational');
  const [hospitalId, setHospitalId] = useState('H03');
  const [routingMode, setRoutingMode] = useState<RoutingMode>('fastest_delivery');
  const [blockedEdu, setBlockedEdu] = useState<string[]>([]);
  const [trace, setTrace] = useState<any | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [stepIdx, setStepIdx] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speedMs, setSpeedMs] = useState(550);

  const loadTrace = async (mode = labMode, hid = hospitalId, rm = routingMode, blk = blockedEdu) => {
    setLoading(true);
    setPlaying(false);
    setError(null);
    try {
      const res = await api.getAlgorithmTrace(
        mode === 'educational'
          ? { mode: 'educational', source: 'S', target: 'T', blocked_edge_ids: blk }
          : { mode: 'jammu', hospital_id: hid, routing_mode: rm, max_steps: 180 },
      );
      setTrace(res);
      setStepIdx(0);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadTrace();
  }, [labMode]);

  const steps: any[] = trace?.steps || [];
  const currentStep = steps[stepIdx] || null;

  useEffect(() => {
    if (!playing || !steps.length) return;
    if (stepIdx >= steps.length - 1) {
      setPlaying(false);
      return;
    }
    const id = window.setTimeout(() => setStepIdx((s) => Math.min(steps.length - 1, s + 1)), speedMs);
    return () => window.clearTimeout(id);
  }, [playing, stepIdx, steps.length, speedMs]);

  // Keyboard shortcuts: Space play/pause, arrows step, R reset
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT' || (e.target as HTMLElement)?.tagName === 'SELECT') return;
      if (e.code === 'Space') {
        e.preventDefault();
        setPlaying((p) => !p);
      } else if (e.key === 'ArrowRight') {
        setStepIdx((s) => Math.min(steps.length - 1, s + 1));
      } else if (e.key === 'ArrowLeft') {
        setStepIdx((s) => Math.max(0, s - 1));
      } else if (e.key.toLowerCase() === 'r') {
        setPlaying(false);
        setStepIdx(0);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [steps.length]);

  const activeLine = currentStep ? LINE_MAP[currentStep.line] ?? -1 : -1;
  const settledSet = useMemo(() => new Set<string>(currentStep?.settled || []), [currentStep]);
  const discoveredSet = useMemo(() => new Set<string>(currentStep?.discovered || []), [currentStep]);
  const examinedSet = useMemo(() => new Set<string>(currentStep?.examined_edges || []), [currentStep]);
  const relaxedSet = useMemo(() => new Set<string>(currentStep?.relaxed_edges || []), [currentStep]);
  const isDone = currentStep?.type === 'done';
  const finalPathEdges = useMemo(
    () => new Set<string>(isDone ? trace?.path_edges || [] : []),
    [isDone, trace],
  );
  const finalPathNodes = useMemo(
    () => new Set<string>(isDone ? trace?.path_nodes || [] : []),
    [isDone, trace],
  );

  const jammuSettledPoints = useMemo<[number, number][]>(() => {
    if (labMode !== 'jammu' || !steps.length) return [];
    const pts: [number, number][] = [];
    for (let i = 0; i <= stepIdx; i++) {
      const s = steps[i];
      if (s?.type === 'settle' && s.lat != null && s.lon != null) {
        pts.push([s.lat, s.lon]);
      }
    }
    return pts;
  }, [labMode, steps, stepIdx]);

  const toggleEduEdge = (eid: string) => {
    const next = blockedEdu.includes(eid) ? blockedEdu.filter((x) => x !== eid) : [...blockedEdu, eid];
    setBlockedEdu(next);
    loadTrace('educational', hospitalId, routingMode, next);
  };

  return (
    <div className="h-full overflow-y-auto thin-scroll p-4 lg:p-5 space-y-4">
      {/* Header & Mode Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold text-slate-900 dark:text-white tracking-tight">
            Algorithm Lab — Custom Dijkstra Visualiser
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Executes our scratch-built binary Min-Heap Dijkstra engine (<code className="font-mono">{isPages ? 'frontend/src/services/graph.js' : 'backend/algorithms/dijkstra.py'}</code>). Space = Play/Pause, Arrows = Step, R = Reset.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="inline-flex bg-slate-200/70 dark:bg-slate-800 p-0.5 rounded-lg border border-slate-300/60 dark:border-slate-700">
            <button
              onClick={() => setLabMode('educational')}
              className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md btn-press ${
                labMode === 'educational'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <BookOpen className="w-3.5 h-3.5" /> Classroom Graph (12 Nodes)
            </button>
            <button
              onClick={() => setLabMode('jammu')}
              className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md btn-press ${
                labMode === 'jammu'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <MapIcon className="w-3.5 h-3.5" /> Jammu Network Trace
            </button>
          </div>
        </div>
      </div>

      {/* Jammu Trace Controls */}
      {labMode === 'jammu' && (
        <div className="flex flex-wrap items-center gap-2 p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <span className="text-xs font-medium text-slate-600 dark:text-slate-300">Destination:</span>
          <select
            value={hospitalId}
            onChange={(e) => setHospitalId(e.target.value)}
            className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
          >
            {hospitals.map((h) => (
              <option key={h.id} value={h.id}>
                {h.code} — {h.name}
              </option>
            ))}
          </select>
          <select
            value={routingMode}
            onChange={(e) => setRoutingMode(e.target.value as RoutingMode)}
            className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
          >
            <option value="shortest_distance">Shortest Distance</option>
            <option value="fastest_delivery">Fastest Delivery</option>
            <option value="blood_sensitive">Blood-Sensitive Route</option>
          </select>
          <button
            onClick={() => loadTrace('jammu', hospitalId, routingMode, blockedEdu)}
            disabled={loading}
            className="px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-medium btn-press"
          >
            {loading ? 'Tracing...' : 'Run Jammu Trace'}
          </button>
          {trace?.mode === 'jammu' && (
            <span className="ml-auto text-[11px] font-mono text-slate-500 tabular-nums">
              {trace.total_raw_events} raw events → {trace.sampled_events} sampled · {trace.distance_km} km / {trace.eta_min} min
            </span>
          )}
        </div>
      )}

      {/* Playback Transport Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
        <div className="flex items-center gap-1.5">
          <button
            onClick={() => {
              setPlaying(false);
              setStepIdx(0);
            }}
            className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 btn-press"
            title="Reset (R)"
          >
            <RotateCcw className="w-4 h-4" />
          </button>
          <button
            onClick={() => {
              setPlaying(false);
              setStepIdx((s) => Math.max(0, s - 1));
            }}
            className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 btn-press"
            title="Previous Step (Left Arrow)"
          >
            <SkipBack className="w-4 h-4" />
          </button>
          <button
            onClick={() => {
              if (stepIdx >= steps.length - 1) setStepIdx(0);
              setPlaying((p) => !p);
            }}
            className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-red-600 dark:hover:bg-red-700 text-white text-xs font-semibold btn-press"
          >
            {playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            {playing ? 'Pause' : stepIdx >= steps.length - 1 && steps.length > 0 ? 'Replay' : 'Run Algorithm'}
          </button>
          <button
            onClick={() => {
              setPlaying(false);
              setStepIdx((s) => Math.min(steps.length - 1, s + 1));
            }}
            className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 btn-press"
            title="Next Step (Right Arrow)"
          >
            <SkipForward className="w-4 h-4" />
          </button>
          <button
            onClick={() => {
              setPlaying(false);
              setStepIdx(Math.max(0, steps.length - 1));
            }}
            className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 btn-press"
            title="Skip to Final Result"
          >
            <FastForward className="w-4 h-4" />
          </button>
        </div>

        <div className="flex items-center gap-3 text-xs">
          <span className="font-mono text-slate-600 dark:text-slate-300 tabular-nums">
            Step {steps.length ? stepIdx + 1 : 0} / {steps.length}
          </span>
          <label className="flex items-center gap-1.5 text-slate-500">
            Speed
            <select
              value={speedMs}
              onChange={(e) => setSpeedMs(Number(e.target.value))}
              className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono text-[11px]"
            >
              <option value={1000}>0.5x</option>
              <option value={550}>1x</option>
              <option value={220}>2.5x</option>
              <option value={80}>5x</option>
              <option value={30}>10x</option>
            </select>
          </label>
        </div>
      </div>

      {/* Live Step Status Banner */}
      {currentStep && (
        <div className="px-3.5 py-2.5 rounded-xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900/60 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 font-mono text-blue-900 dark:text-blue-200">
            <span className="px-1.5 py-0.5 rounded bg-blue-600 text-white uppercase text-[10px] font-semibold">
              {currentStep.type}
            </span>
            <span>{currentStep.message}</span>
          </div>
          {currentStep.type === 'relax' && (
            <span className="font-mono text-[11px] text-emerald-700 dark:text-emerald-300 font-semibold tabular-nums">
              dist[{currentStep.neighbor}]: {currentStep.old_dist ?? '∞'} → {currentStep.new_dist} (via {currentStep.predecessor})
            </span>
          )}
        </div>
      )}

      {error && (
        <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      {/* Main Split: Visualization Canvas + Pseudocode & Priority Queue */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <div className="xl:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden flex flex-col">
          <div className="px-3.5 py-2 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs">
            <div className="font-semibold text-slate-800 dark:text-slate-100">
              {trace?.title || 'Loading graph...'}
            </div>
            <div className="text-[11px] text-slate-500">
              {labMode === 'educational' ? 'Click any edge to toggle road blockage' : 'Blue = settled exploration, Red = optimal path'}
            </div>
          </div>

          {labMode === 'educational' && trace?.nodes ? (
            <div className="p-2 bg-slate-50/70 dark:bg-slate-950/40 overflow-x-auto">
              <svg viewBox="0 0 900 420" className="w-full min-w-[640px] h-auto select-none">
                <defs>
                  <marker id="arr-def" viewBox="0 0 10 10" refX="26" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                    <path d="M 0 0 L 10 5 L 0 10 z" fill="#94A3B8" />
                  </marker>
                  <marker id="arr-rel" viewBox="0 0 10 10" refX="26" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                    <path d="M 0 0 L 10 5 L 0 10 z" fill="#F59E0B" />
                  </marker>
                  <marker id="arr-path" viewBox="0 0 10 10" refX="26" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                    <path d="M 0 0 L 10 5 L 0 10 z" fill="#DC2626" />
                  </marker>
                </defs>

                {/* Directed Edges */}
                {trace.edges.map((e: any) => {
                  const u = trace.nodes.find((n: any) => n.id === e.u);
                  const v = trace.nodes.find((n: any) => n.id === e.v);
                  if (!u || !v) return null;
                  const isPath = finalPathEdges.has(e.id);
                  const isRelaxed = relaxedSet.has(e.id);
                  const isExamined = examinedSet.has(e.id);
                  const isCur = currentStep?.edge_id === e.id;
                  const stroke = e.blocked
                    ? '#475569'
                    : isPath
                      ? '#DC2626'
                      : isCur
                        ? '#2563EB'
                        : isRelaxed
                          ? '#F59E0B'
                          : isExamined
                            ? '#64748B'
                            : '#CBD5E1';
                  const sw = isPath ? 4 : isCur ? 3.5 : isRelaxed ? 2.8 : 2;
                  const mx = (u.x + v.x) / 2;
                  const my = (u.y + v.y) / 2;
                  return (
                    <g key={e.id} onClick={() => toggleEduEdge(e.id)} className="cursor-pointer">
                      <line
                        x1={u.x}
                        y1={u.y}
                        x2={v.x}
                        y2={v.y}
                        stroke="transparent"
                        strokeWidth={14}
                      />
                      <line
                        x1={u.x}
                        y1={u.y}
                        x2={v.x}
                        y2={v.y}
                        stroke={stroke}
                        strokeWidth={sw}
                        strokeDasharray={e.blocked ? '5 5' : undefined}
                        markerEnd={isPath ? 'url(#arr-path)' : isRelaxed ? 'url(#arr-rel)' : 'url(#arr-def)'}
                      />
                      <rect
                        x={mx - 14}
                        y={my - 9}
                        width={28}
                        height={18}
                        rx={4}
                        fill={e.blocked ? '#0F172A' : isPath ? '#FEE2E2' : '#FFFFFF'}
                        stroke={isPath ? '#DC2626' : '#CBD5E1'}
                        strokeWidth={1}
                      />
                      <text
                        x={mx}
                        y={my + 4}
                        textAnchor="middle"
                        fontSize={10}
                        fontWeight={600}
                        fontFamily="JetBrains Mono, monospace"
                        fill={e.blocked ? '#F8FAFC' : isPath ? '#B91C1C' : '#334155'}
                      >
                        {e.blocked ? '✕' : e.weight}
                      </text>
                    </g>
                  );
                })}

                {/* Graph Nodes */}
                {trace.nodes.map((n: any) => {
                  const isSrc = n.id === trace.source;
                  const isTgt = n.id === trace.target;
                  const isCur = currentStep?.current === n.id;
                  const isSettled = settledSet.has(n.id);
                  const isDisc = discoveredSet.has(n.id);
                  const isPathNode = finalPathNodes.has(n.id);
                  const dVal = currentStep?.distances?.[n.id];

                  let fill = '#FFFFFF';
                  let stroke = '#64748B';
                  let textFill = '#0F172A';
                  if (isPathNode) {
                    fill = '#DC2626';
                    stroke = '#991B1B';
                    textFill = '#FFFFFF';
                  } else if (isCur) {
                    fill = '#2563EB';
                    stroke = '#1D4ED8';
                    textFill = '#FFFFFF';
                  } else if (isSettled) {
                    fill = '#16A34A';
                    stroke = '#15803D';
                    textFill = '#FFFFFF';
                  } else if (isDisc) {
                    fill = '#FEF3C7';
                    stroke = '#D97706';
                    textFill = '#92400E';
                  } else if (isSrc) {
                    fill = '#FEE2E2';
                    stroke = '#DC2626';
                  } else if (isTgt) {
                    fill = '#DBEAFE';
                    stroke = '#2563EB';
                  }

                  return (
                    <g key={n.id}>
                      <circle cx={n.x} cy={n.y} r={22} fill={fill} stroke={stroke} strokeWidth={isCur ? 3.5 : 2.2} />
                      <text
                        x={n.x}
                        y={n.y + 4}
                        textAnchor="middle"
                        fontSize={13}
                        fontWeight={700}
                        fontFamily="JetBrains Mono, monospace"
                        fill={textFill}
                      >
                        {n.id}
                      </text>
                      <text
                        x={n.x}
                        y={n.y - 29}
                        textAnchor="middle"
                        fontSize={10}
                        fontWeight={600}
                        fontFamily="JetBrains Mono, monospace"
                        fill="#475569"
                      >
                        {dVal == null ? '∞' : Number(dVal).toFixed(1)}
                      </text>
                      {(isSrc || isTgt) && (
                        <text
                          x={n.x}
                          y={n.y + 37}
                          textAnchor="middle"
                          fontSize={10}
                          fontWeight={600}
                          fill={isSrc ? '#DC2626' : '#2563EB'}
                        >
                          {isSrc ? 'Source' : 'Target'}
                        </text>
                      )}
                    </g>
                  );
                })}
              </svg>
              <div className="flex flex-wrap items-center justify-between gap-2 px-2 pb-1 text-[11px] text-slate-500">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="flex items-center gap-1"><i className="w-2.5 h-2.5 rounded-full bg-white border border-slate-500" /> Unvisited</span>
                  <span className="flex items-center gap-1"><i className="w-2.5 h-2.5 rounded-full bg-amber-100 border border-amber-600" /> Discovered</span>
                  <span className="flex items-center gap-1"><i className="w-2.5 h-2.5 rounded-full bg-blue-600" /> Processing</span>
                  <span className="flex items-center gap-1"><i className="w-2.5 h-2.5 rounded-full bg-emerald-600" /> Settled</span>
                  <span className="flex items-center gap-1"><i className="w-2.5 h-2.5 rounded-full bg-red-600" /> Shortest Path</span>
                </div>
                <span className="italic">{trace.disclaimer}</span>
              </div>
            </div>
          ) : (
            <div className="h-[420px]">
              <JammuMap
                bloodBank={bloodBank}
                hospitals={hospitals}
                selectedHospitalId={hospitalId}
                onSelectHospital={(id) => {
                  setHospitalId(id);
                  loadTrace('jammu', id, routingMode, blockedEdu);
                }}
                mapLayer={mapLayer}
                onChangeMapLayer={onChangeMapLayer}
                routes={[]}
                selectedRouteIndex={0}
                onSelectRouteIndex={() => {}}
                majorRoads={[]}
                showTrafficOverlay={false}
                onToggleTrafficOverlay={() => {}}
                blockedRoads={[]}
                showCriticalOverlay={false}
                onToggleCriticalOverlay={() => {}}
                roadClosureMode={false}
                onToggleRoadClosureMode={() => {}}
                onEdgeClickAction={async () => {}}
                cameraFollow={false}
                onCameraFollowChange={() => {}}
                jammuSettledPoints={jammuSettledPoints}
                jammuTraceCoords={isDone ? trace?.path_coords || [] : []}
                fitTrigger={trace?.mode === 'jammu' ? 1 : 0}
                showControls={false}
              />
            </div>
          )}
        </div>

        {/* Right Side: Pseudocode + Priority Queue */}
        <div className="xl:col-span-4 space-y-4">
          <div className="bg-slate-950 text-slate-200 rounded-xl border border-slate-800 overflow-hidden">
            <div className="px-3.5 py-2 border-b border-slate-800 text-xs font-semibold flex items-center justify-between">
              <span>Dijkstra Pseudocode</span>
              <span className="font-mono text-[10px] text-slate-400">O((V + E) log V)</span>
            </div>
            <pre className="p-2.5 font-mono text-[11px] leading-relaxed overflow-x-auto">
              {PSEUDOCODE.map((line, i) => (
                <div
                  key={i}
                  className={`px-2 py-0.5 rounded ${
                    activeLine === i ? 'bg-blue-600/35 text-white border-l-2 border-blue-400' : 'text-slate-400'
                  }`}
                >
                  {line}
                </div>
              ))}
            </pre>
          </div>

          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
            <div className="px-3.5 py-2 border-b border-slate-200 dark:border-slate-800 text-xs font-semibold flex items-center justify-between">
              <span className="flex items-center gap-1.5">
                <Layers className="w-3.5 h-3.5 text-blue-600" /> Binary Min-Heap Priority Queue
              </span>
              <span className="font-mono text-[10px] text-slate-500 tabular-nums">
                {currentStep?.pq?.length || 0} shown
              </span>
            </div>
            <div className="p-2.5 max-h-[185px] overflow-y-auto thin-scroll space-y-1">
              {currentStep?.pq?.length ? (
                currentStep.pq.map((entry: any, i: number) => (
                  <div
                    key={`${entry.node}_${entry.cost}_${i}`}
                    className={`flex items-center justify-between px-2.5 py-1 rounded-md text-xs font-mono tabular-nums border ${
                      entry.stale
                        ? 'bg-slate-50 dark:bg-slate-800/40 text-slate-400 border-dashed border-slate-300 dark:border-slate-700 line-through'
                        : i === 0
                          ? 'bg-blue-50 dark:bg-blue-950/40 text-blue-800 dark:text-blue-200 border-blue-200 dark:border-blue-800 font-semibold'
                          : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800'
                    }`}
                  >
                    <span>
                      Node {entry.node} {entry.stale ? '(stale)' : ''}
                    </span>
                    <span>cost {entry.cost}</span>
                  </div>
                ))
              ) : (
                <div className="text-xs text-slate-400 py-4 text-center">Priority queue empty.</div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Metrics Strip */}
      {trace?.metrics && (
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2.5">
          {[
            { label: 'Total Nodes (V)', value: trace.metrics.total_nodes.toLocaleString() },
            { label: 'Total Edges (E)', value: trace.metrics.total_edges.toLocaleString() },
            { label: 'Settled Nodes', value: trace.metrics.settled_nodes.toLocaleString() },
            { label: 'Explored Edges', value: trace.metrics.explored_edges.toLocaleString() },
            { label: 'Relaxations', value: trace.metrics.relaxations.toLocaleString() },
            { label: 'Runtime (ms)', value: `${trace.metrics.execution_time_ms}` },
          ].map((m) => (
            <div
              key={m.label}
              className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
            >
              <div className="text-[10px] uppercase tracking-wider text-slate-500">{m.label}</div>
              <div className="text-base font-bold font-mono tabular-nums text-slate-900 dark:text-white mt-0.5">
                {m.value}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Educational Distance Table + Viva Primer */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {labMode === 'educational' && trace?.nodes && (
          <div className="lg:col-span-6 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
            <div className="px-3.5 py-2 border-b border-slate-200 dark:border-slate-800 text-xs font-semibold">
              Distance &amp; Predecessor Table
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500">
                  <tr>
                    <th className="text-left px-3 py-1.5 font-medium">Node</th>
                    <th className="text-right px-3 py-1.5 font-medium">Distance</th>
                    <th className="text-center px-3 py-1.5 font-medium">Predecessor</th>
                    <th className="text-center px-3 py-1.5 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono tabular-nums">
                  {trace.nodes.map((n: any) => {
                    const d = currentStep?.distances?.[n.id];
                    const p = currentStep?.predecessors?.[n.id];
                    const settled = settledSet.has(n.id);
                    return (
                      <tr key={n.id} className={currentStep?.current === n.id ? 'bg-blue-50/70 dark:bg-blue-950/30' : ''}>
                        <td className="px-3 py-1 font-semibold">{n.id}</td>
                        <td className="px-3 py-1 text-right">{d == null ? '∞' : Number(d).toFixed(2)}</td>
                        <td className="px-3 py-1 text-center">{p || '—'}</td>
                        <td className="px-3 py-1 text-center font-sans">
                          <span
                            className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${
                              settled
                                ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300'
                                : d != null
                                  ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                                  : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
                            }`}
                          >
                            {settled ? 'Settled' : d != null ? 'Discovered' : 'Unvisited'}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        <div className={`${labMode === 'educational' ? 'lg:col-span-6' : 'lg:col-span-12'} bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-2.5 text-xs leading-relaxed text-slate-600 dark:text-slate-300`}>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
            Viva Quick Reference: Why Dijkstra Works Here
          </h3>
          <p>
            <strong>Weighted Directed Graph:</strong> Intersections in Jammu are vertices (<em>V</em>) and driveable one-way/two-way road segments are directed edges (<em>E</em>) weighted by distance, travel time, or blood-sensitive cost.
          </p>
          <p>
            <strong>Greedy Optimality &amp; Non-Negative Weights:</strong> When a node is popped with the minimum tentative cost from the Min-Heap, no future path through remaining nodes can yield a smaller total because all edge weights are ≥ 0. Negative weights break this guarantee (use Bellman-Ford instead).
          </p>
          <p>
            <strong>Stale Heap Entries:</strong> Python’s <code className="font-mono">heapq</code> lacks decrease-key, so we push a better duplicate entry and skip outdated pops in O(1) once a node is settled.
          </p>
          <p>
            <strong>Path Reconstruction:</strong> Backtracking <code className="font-mono">predecessor[v]</code> from destination to GMC Blood Bank recovers the exact ordered road-segment sequence and full OpenStreetMap geometry.
          </p>
        </div>
      </div>
    </div>
  );
};
