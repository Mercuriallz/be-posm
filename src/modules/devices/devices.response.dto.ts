export class DeviceDto {
  id!: string;
  outletId!: string;
  name!: string;
  /** Dipakai di nomor struk `{kodeOutlet}-{kodePerangkat}-{urutan}`. */
  code!: string;
  lastSeenAt!: string | null;
  createdAt!: string;
  version!: number;
}

export class OkDto {
  ok!: boolean;
}
