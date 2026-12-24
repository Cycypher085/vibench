# /usr/bin/python3 -I xz.py <tar> <output> <dictionary in MiB>: compresses a package (package.ts). Apple's Python has
# the system's liblzma and can set the size of the dictionary, which /usr/bin/tar cannot. Reading takes as much memory
# as the dictionary has. The same tar gives the same bytes, as long as liblzma is the same version.
import lzma
import sys

source, target, mebibytes = sys.argv[1:]
filters = [{'id': lzma.FILTER_LZMA2, 'preset': 6, 'dict_size': int(mebibytes) << 20}]
compressor = lzma.LZMACompressor(format=lzma.FORMAT_XZ, check=lzma.CHECK_CRC64, filters=filters)
with open(source, 'rb') as reader, open(target, 'wb') as writer:
    while chunk := reader.read(1 << 20):
        writer.write(compressor.compress(chunk))
    writer.write(compressor.flush())
