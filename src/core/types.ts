export type Kind = 'Work' | 'Spread' | 'Leave' | 'Holiday';

export interface LogEntry {
  row: number;
  /** YYYY-MM-DD */
  date: string;
  details: string;
  hours: number;
}

export interface Code {
  task: string;
  chargeCode: string;
  type: string;
  btId: string;
  description: string;
  remark: string;
  kind: Kind;
}

export interface Warning {
  row?: number;
  date?: string;
  message: string;
}
