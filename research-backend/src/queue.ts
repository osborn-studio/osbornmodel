export class JobQueue {
  private q: string[] = [];
  private running = false;

  constructor(private runner: (jobId: string) => Promise<void>) {}

  enqueue(jobId: string): void {
    this.q.push(jobId);
    void this.tick();
  }

  private async tick(): Promise<void> {
    if (this.running) return;
    const id = this.q.shift();
    if (!id) return;
    this.running = true;
    try {
      await this.runner(id);
    } catch {
      // runner 内部应自行落库错误；此处仅保证队列继续
    } finally {
      this.running = false;
      void this.tick();
    }
  }
}
