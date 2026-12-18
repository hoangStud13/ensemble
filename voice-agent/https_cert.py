"""Issue one local TLS leaf. The signing key never leaves this process."""
import ipaddress
import socket
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.x509.oid import ExtendedKeyUsageOID, NameOID


def main():
    directory = Path(__file__).resolve().parents[1] / ".certs"
    directory.mkdir(mode=0o700, exist_ok=True)
    hostname = socket.gethostname()
    addresses = {"127.0.0.1", "::1", *sys.argv[1:]}
    if not sys.argv[1:]:
        addresses.update(ip for ip in socket.gethostbyname_ex(hostname)[2]
                         if ipaddress.ip_address(ip).is_private)
    names = [x509.DNSName("localhost"), x509.DNSName(hostname)]
    for address in sorted(addresses):
        ip = ipaddress.ip_address(address)
        if not ip.is_private:
            raise ValueError("Only local addresses are allowed")
        names.append(x509.IPAddress(ip))
    signer = ec.generate_private_key(ec.SECP256R1())
    key = ec.generate_private_key(ec.SECP256R1())
    name = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "Ensemble local development")])
    issuer = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "Ensemble local TLS (30 days)")])
    now = datetime.now(timezone.utc)
    limits = [x509.DNSName("localhost"), x509.DNSName(hostname)]
    limits.extend(x509.IPAddress(ipaddress.ip_network(ip)) for ip in sorted(addresses))
    ca = (x509.CertificateBuilder().subject_name(issuer).issuer_name(issuer)
          .public_key(signer.public_key()).serial_number(x509.random_serial_number())
          .not_valid_before(now - timedelta(minutes=5)).not_valid_after(now + timedelta(days=30))
          .add_extension(x509.BasicConstraints(ca=True, path_length=0), critical=True)
          .add_extension(x509.KeyUsage(False, False, False, False, False, True, True, False, False), critical=True)
          .add_extension(x509.NameConstraints(limits, None), critical=True)
          .add_extension(x509.SubjectKeyIdentifier.from_public_key(signer.public_key()), critical=False)
          .sign(signer, hashes.SHA256()))
    cert = (x509.CertificateBuilder().subject_name(name).issuer_name(issuer)
            .public_key(key.public_key()).serial_number(x509.random_serial_number())
            .not_valid_before(now - timedelta(minutes=5)).not_valid_after(now + timedelta(days=30))
            .add_extension(x509.BasicConstraints(ca=False, path_length=None), critical=True)
            .add_extension(x509.SubjectAlternativeName(names), critical=False)
            .add_extension(x509.KeyUsage(True, False, False, False, False, False, False, False, False), critical=True)
            .add_extension(x509.AuthorityKeyIdentifier.from_issuer_public_key(signer.public_key()), critical=False)
            .add_extension(x509.ExtendedKeyUsage([ExtendedKeyUsageOID.SERVER_AUTH]), critical=False)
            .sign(signer, hashes.SHA256()))
    (directory / "ensemble-root.crt").write_bytes(ca.public_bytes(serialization.Encoding.DER))
    (directory / "localhost.key").write_bytes(key.private_bytes(
        serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()))
    (directory / "localhost.crt").write_bytes(cert.public_bytes(serialization.Encoding.PEM))
    print("Local TLS certificate:", hostname, *sorted(addresses))
    print("Root SHA256:", ca.fingerprint(hashes.SHA256()).hex())


if __name__ == "__main__":
    main()
