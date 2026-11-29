"use client";

import { useEffect, useRef, useState } from "react";

import { INITIAL_CALL_STATE, LiveCall, type CallCamera, type CallHandlers, type CallState } from "./liveCall";

export type { CallCamera, CallResult, CallSetup, CallStatus } from "./liveCall";

/** React wrapper around LiveCall. Handlers are read at call time, so they can change freely. */
export function useLiveCall(handlers: CallHandlers) {
  const [state, setState] = useState<CallState>(INITIAL_CALL_STATE);
  const handlersRef = useRef(handlers);
  const callRef = useRef<LiveCall | null>(null);

  useEffect(() => {
    handlersRef.current = handlers;
  });

  useEffect(() => {
    const call = new LiveCall(
      {
        getSetup: () => handlersRef.current.getSetup(),
        onCheckpoint: (result) => handlersRef.current.onCheckpoint?.(result),
        onEnded: (result) => handlersRef.current.onEnded(result),
      },
      setState,
    );
    callRef.current = call;
    return () => call.teardown();
  }, []);

  return {
    ...state,
    start: (camera?: CallCamera, micDeviceId?: string) => callRef.current?.start(camera, micDeviceId),
    setMuted: (muted: boolean) => callRef.current?.setMuted(muted),
    hangUp: () => callRef.current?.finish(),
  };
}
