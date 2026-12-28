/** Remove the static first-paint bar of index.html (#boot) once the app has drawn its own shell. */
export function bootDone(): void {
  document.getElementById('boot')?.remove();
}
