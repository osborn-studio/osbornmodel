export class JobQueue {
  private q: string[] = [];
  private active = 0;

  constructor(private runner: (jobId: string) => Promise<void>, private concurrency = 1) {
    if (this.concurrency < 1) this.concurrency = 1;
  }

  enqueue(jobId: string): void {
    this.q.push(jobId);
    this.pump();
  }

  private pump(): void {
    while (this.active < this.concurrency && this.q.length > 0) {
      const id = this.q.shift() as string;
      this.active++;
      this.runner(id)
        .catch(() => { /* runner 自行落库错误；此处仅保证队列继续 */ })
        .finally(() => { this.active--; this.pump(); });
    }
  }
}
