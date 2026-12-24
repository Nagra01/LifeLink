import { isPages } from '../deployment';
import { LocateFixed, Radio, Route, TrafficCone, RefreshCw } from 'lucide-react';
import type { RouteSegment } from '../types';
import type { TrafficSnapshot } from '../services/api';
import { isApproximate, type Fix } from '../services/gps';

export interface DispatchSourcesProps {
  gpsEnabled: boolean;
  fix: Fix | null;
  gpsError: string;
  retryGPS: () => void;
  changeGPS: (enabled: boolean) => void;
  changeTraffic: (enabled: boolean) => void;
  flow: (TrafficSnapshot & { updated: number }) | null;
  liveTraffic: boolean;
  trafficReady: boolean;
  flowBusy: boolean;
  flowError: string;
  starting: boolean;
}

export function DispatchSources({ sources, active, segments }: {
  sources: DispatchSourcesProps; active: boolean; segments: RouteSegment[];
}) {
  const { gpsEnabled, fix, gpsError, flow, liveTraffic, flowBusy, flowError, starting } = sources;
  const approximate = isApproximate(fix);
  const liveSegments = segments.filter(s => s.live && flow?.weights[s.edge_id] !== undefined);
  const sample = liveSegments.find(s => flow?.speeds?.[s.edge_id]);
  const speed = sample && flow?.speeds?.[sample.edge_id];
  return (
    <section aria-label="Data sources" className="space-y-2">
      <div className="source-row">
        <span>Location</span>
        <div role="group" aria-label="Location source">
          <button disabled={active || starting} aria-pressed={!gpsEnabled} onClick={() => sources.changeGPS(false)}>
            <Route /> Simulated
          </button>
          <button disabled={active || starting} aria-pressed={gpsEnabled} onClick={() => sources.changeGPS(true)}
            title={isPages ? 'Calculate routes in this tab using your location' : 'Use this browser’s location for routing on the local server'}>
            <LocateFixed /> Live GPS
          </button>
        </div>
      </div>
      {gpsEnabled && (
        <div role="status" className={gpsError || approximate ? 'source-alert' : 'source-info'}>
          {gpsError || (fix
            ? approximate
              ? <><strong>Approximate location · ±{Math.ceil(fix.accuracy).toLocaleString()} m</strong>
                  <div>{active ? 'Progress is estimated. Automatic off-route detection is paused.' : 'Check the starting point on the map before dispatch.'} Checking for better accuracy automatically.</div></>
              : <span className="tabular-nums">{fix.lat.toFixed(5)}, {fix.lon.toFixed(5)} · ±{Math.ceil(fix.accuracy)} m</span>
            : 'Waiting for location permission or a GPS fix…')}
          {gpsError && <button onClick={sources.retryGPS} className="ml-2 font-bold underline">Retry</button>}
          <div>{isPages ? 'This tab processes your location for routing.' : 'Device location goes to this routing server.'} {active ? 'Cancel to stop tracking.' : 'Switch to simulated to stop.'}</div>
        </div>
      )}
      {isPages ? (
        <div className="source-info flex items-center gap-2">
          <TrafficCone className="h-4 w-4 shrink-0" />
          <span>Simulated traffic · GitHub Pages</span>
        </div>
      ) : (
        <div className="source-row">
          <span>Traffic</span>
          <div role="group" aria-label="Traffic source">
            <button disabled={starting} aria-pressed={!liveTraffic} onClick={() => sources.changeTraffic(false)}>
              <TrafficCone /> Simulated
            </button>
            <button disabled={starting} aria-pressed={liveTraffic}
              onClick={() => sources.changeTraffic(true)} title="Sample route road locations with TomTom every 90 seconds">
              {flowBusy ? <RefreshCw className="animate-spin" /> : <Radio />} Live traffic
            </button>
          </div>
        </div>
      )}
      {flowError && <div role="alert" className="source-alert">
        {flowError} Using simulated traffic. {liveTraffic && 'Live traffic will retry automatically.'}
      </div>}
      {liveTraffic && !flowError && <div role="status" className="source-info">
        {!sources.trafficReady ? 'Live traffic selected. Waiting for a route before contacting TomTom.'
          : flowBusy ? 'Checking route segments with TomTom…'
          : flow ? <>TomTom · {liveSegments.length} segments on this route · {new Date(flow.updated).toLocaleTimeString()}</>
          : 'Live traffic selected. Waiting for the next allowed refresh.'}
        {!flowBusy && speed && sample && (
          <div className="my-1 rounded-lg bg-white/60 dark:bg-black/20 px-2 py-1.5">
            <div className="font-semibold truncate" title={sample.name}>{sample.name}</div>
            <div className="tabular-nums">
              <strong>{speed.current_kmph} km/h now</strong> · {speed.free_flow_kmph} km/h free flow
            </div>
          </div>
        )}
        <div>{flow
          ? 'Updates every 90 s. Unmatched roads use simulation.'
          : 'Traffic stays simulated until readings arrive.'}</div>
      </div>}
    </section>
  );
}
