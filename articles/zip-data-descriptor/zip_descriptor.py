"""在内存中对照两种 ZIP 写法。偏移量只用于本例的单条目、非 ZIP64 归档。"""

from binascii import crc32
from io import BytesIO, UnsupportedOperation
from struct import unpack_from
from zipfile import BadZipFile, ZIP_STORED, ZipFile, ZipInfo

DATA = bytes.fromhex("41 50 4b 07 08 42")
SIGNATURE = bytes.fromhex("50 4b 07 08")


class ForwardOnly(BytesIO):
    def seekable(self):
        return False

    def seek(self, offset, whence=0):
        raise UnsupportedOperation("forward only")


def inspect_archive(output):
    entry = ZipInfo("a.bin", date_time=(2026, 12, 31, 0, 0, 0))
    entry.compress_type = ZIP_STORED
    with ZipFile(output, "w") as archive:
        with archive.open(entry, "w") as member:
            member.write(DATA)
        partial = output.getvalue()

    raw = output.getvalue()
    with ZipFile(BytesIO(raw)) as archive:
        info = archive.getinfo("a.bin")
        assert archive.read(info) == DATA

    # 从本地文件头读取标志、校验值、两个长度和变长字段的字节数。
    header = info.header_offset
    flags, = unpack_from("<H", raw, header + 6)
    local = unpack_from("<III", raw, header + 14)
    name_size, extra_size = unpack_from("<HH", raw, header + 26)
    start = header + 30 + name_size + extra_size
    end = start + info.compress_size
    central = (info.CRC, info.compress_size, info.file_size)
    assert central == (crc32(DATA), len(DATA), len(DATA))
    assert raw[start:end] == DATA

    print(f"{type(output).__name__}: bit3={int(bool(flags & 8))}, "
          f"local_size={local[2]}, directory_size={info.file_size}")
    if flags & 8:
        assert local == (0, 0, 0)
        assert raw[end:end + 4] == SIGNATURE
        assert unpack_from("<III", raw, end + 4) == central
        print(f"data=[{start}, {end}), first_match={raw.index(SIGNATURE, start)}")
        print(f"descriptor@{end}: {raw[end:end + 16].hex(' ')}")
        try:
            ZipFile(BytesIO(partial)).close()
        except BadZipFile:
            print(f"after_member={len(partial)} (BadZipFile), complete={len(raw)}")
        else:
            raise AssertionError("归档关闭前不应已有完整的中央目录")
    else:
        assert local == central
        assert raw[end:end + 4] == b"PK\x01\x02"


if __name__ == "__main__":
    inspect_archive(BytesIO())
    inspect_archive(ForwardOnly())
