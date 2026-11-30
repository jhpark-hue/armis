let pythonStatsApiAvailable = false;

export function setPythonStatsApiAvailable(available: boolean): void {
  pythonStatsApiAvailable = available;
}

export function isPythonStatsApiAvailable(): boolean {
  return pythonStatsApiAvailable;
}
