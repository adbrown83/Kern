<?php

declare(strict_types=1);

namespace App\Http\Controllers;

use App\Domain\Users\UserDirectory;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Gate;
use Symfony\Component\HttpKernel\Exception\HttpExceptionInterface;
use Throwable;

final class KernUserController extends Controller
{
    public function __construct(private readonly UserDirectory $users) {}

    public function index(Request $request): JsonResponse
    {
        Gate::authorize('kern.manage-users');
        $input=$request->query->all();
        $errors=[];
        if (array_diff(array_keys($input), ['q','page','per_page'])) $errors['request']=['Unsupported directory parameter.'];
        $q=$input['q']??'';
        if (!is_string($q)||!$this->safeText($q,120)) $errors['q']=['Search must contain at most 120 characters.'];
        $page=$input['page']??'1';
        if (!$this->positiveInteger($page,100000)) $errors['page']=['Invalid page.'];
        $size=$input['per_page']??'25';
        if (!is_string($size)||!in_array($size,['10','25','50','100'],true)) $errors['per_page']=['Choose an available page size.'];
        if ($errors) return $this->invalid($errors);
        return response()->json($this->users->list(trim($q),(int)$page,(int)$size));
    }

    public function create(Request $request): JsonResponse
    {
        Gate::authorize('kern.manage-users');
        $actorId=(int)$request->user()->id;
        try {
            $retry=$this->users->reserveAttempt($actorId);
            if ($retry>0) return response()->json(['message'=>'Too many account creation attempts. Try again later.'],429,['Retry-After'=>(string)$retry]);
            if (!$request->isJson() || strlen($request->getContent())>8192 || $request->query->count()) {
                return $this->invalid(['request'=>['Submit only the supported account fields as JSON.']]);
            }
            $input=$request->json()->all();
            $expected=['name','email','role','password','password_confirmation'];
            $errors=[];
            if (array_diff(array_keys($input),$expected)) $errors['request']=['Unsupported account field.'];
            $name=$input['name']??null;
            if (!is_string($name)||!$this->safeText($name,120)||trim($name)==='') $errors['name']=['Enter a name of up to 120 characters.'];
            $email=$input['email']??null;
            if (!is_string($email)||strlen($email)>254||!preg_match('/\A[\x21-\x7e]+\z/D',$email)||filter_var($email,FILTER_VALIDATE_EMAIL)===false) $errors['email']=['Enter a valid email address.'];
            $role=$input['role']??null;
            if (!is_string($role)||!in_array($role,['viewer','editor','publisher'],true)) $errors['role']=['Choose an available role.'];
            $password=$input['password']??null;
            if (!is_string($password)||strlen($password)>72||!$this->safeText($password,72)||mb_strlen($password,'UTF-8')<14||preg_match('/\S/u',$password)!==1) {
                $errors['password']=['Use at least 14 characters and at most 72 UTF-8 bytes, without control characters.'];
            }
            $confirmation=$input['password_confirmation']??null;
            if (!is_string($confirmation)||!is_string($password)||$confirmation!==$password) $errors['password_confirmation']=['Password confirmation must match exactly.'];
            if ($errors) return $this->invalid($errors);
            $item=$this->users->create($actorId,trim($name),strtolower(trim($email)),$role,$password);
            if (!$item) return $this->invalid(['email'=>['This email address is already in use.']]);
            return response()->json($item,201);
        } catch (HttpExceptionInterface $e) {
            throw $e;
        } catch (Throwable) {
            // Do not flash inputs or report exception traces that could contain credentials.
            return response()->json(['message'=>'Account creation is temporarily unavailable.'],503);
        }
    }

    private function positiveInteger(mixed $value,int $max):bool
    {
        return is_string($value)&&preg_match('/\A[1-9][0-9]{0,5}\z/D',$value)===1&&(int)$value<=$max;
    }

    private function safeText(string $value,int $max):bool
    {
        return mb_check_encoding($value,'UTF-8')&&mb_strlen($value,'UTF-8')<=$max&&preg_match('/[\x00-\x1f\x7f]|\p{Cc}/u',$value)===0;
    }

    private function invalid(array $errors): JsonResponse
    {
        return response()->json(['message'=>'Check the submitted fields.','errors'=>$errors],422);
    }
}
